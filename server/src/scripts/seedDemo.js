// Demo data: two separate organizations so tenant isolation can be shown live.
//   Acme Studio  (Professional)  owner@acme.test / admin@acme.test / manager@acme.test / member@acme.test
//   Globex Corp  (Free)          owner@globex.test
// Password for every account: Passw0rd!      Safe to re-run: it skips orgs that already exist.
import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { connectDb, disconnectDb } from '../db/connect.js';
import { Customer, Invoice, Membership, Organization, Project, Subscription, Task, TaskActivity, User } from '../models/index.js';
import { audit } from '../services/audit.js';
import { ensurePlans } from '../services/entitlements.js';

const PASSWORD = 'Passw0rd!';
const DAY = 86400000;
const daysFromNow = (n) => new Date(Date.now() + n * DAY);

async function makeOrg({ name, slug, plan, people }) {
  if (await User.exists({ email: people[0].email })) {
    console.log(`- ${name}: already exists, skipped`);
    return null;
  }
  const hash = await bcrypt.hash(PASSWORD, env.bcryptRounds);
  const users = [];
  for (const p of people) users.push(await User.create({ name: p.name, email: p.email, passwordHash: hash, emailVerifiedAt: new Date() }));
  const org = await Organization.create({ name, slug, ownerId: users[0]._id });
  for (let i = 0; i < people.length; i += 1) {
    await Membership.create({ organizationId: org._id, userId: users[i]._id, role: people[i].role });
  }
  const now = new Date();
  await Subscription.create({
    organizationId: org._id, planKey: plan, status: 'ACTIVE', provider: plan === 'free' ? 'none' : 'sandbox',
    currentPeriodStart: now, currentPeriodEnd: plan === 'free' ? undefined : daysFromNow(30),
  });
  await audit({ organizationId: org._id, actor: { id: users[0]._id, type: 'user', name: users[0].name, email: users[0].email } },
    { action: 'org.created', targetType: 'organization', targetId: org._id, targetLabel: name });
  return { org, users };
}

async function main() {
  await connectDb();
  await ensurePlans();

  const acme = await makeOrg({
    name: 'Acme Studio', slug: 'acme-studio', plan: 'professional',
    people: [
      { name: 'Aarav Mehta', email: 'owner@acme.test', role: 'Owner' },
      { name: 'Diya Shah', email: 'admin@acme.test', role: 'Admin' },
      { name: 'Kabir Rao', email: 'manager@acme.test', role: 'Manager' },
      { name: 'Meera Iyer', email: 'member@acme.test', role: 'Member' },
    ],
  });

  if (acme) {
    const { org, users } = acme;
    const [owner, admin, manager, member] = users;
    const organizationId = org._id;
    await Invoice.create({ organizationId, number: 'FS-202611-AB12C', planKey: 'professional', amount: 999, status: 'paid', periodStart: daysFromNow(-30), periodEnd: daysFromNow(0) });

    const projectDefs = [
      { name: 'Website Revamp', description: 'New marketing site and design system.', due: 21, members: [manager, member, admin] },
      { name: 'Mobile App Beta', description: 'iOS/Android beta for the pilot customers.', due: -4, members: [manager, member] },
      { name: 'Q1 Customer Onboarding', description: 'Playbooks and kickoff calls for new accounts.', due: 40, members: [admin, member] },
    ];
    const projects = [];
    for (const d of projectDefs) {
      projects.push(await Project.create({
        organizationId, name: d.name, description: d.description, dueDate: daysFromNow(d.due),
        memberIds: d.members.map((u) => u._id), createdBy: manager._id,
      }));
      await audit({ organizationId, actor: { id: manager._id, type: 'user', name: manager.name, email: manager.email } },
        { action: 'project.created', targetType: 'project', targetId: projects.at(-1)._id, targetLabel: d.name });
    }

    const taskDefs = [
      [0, 'Audit current site content', 'DONE', 'MEDIUM', member, -9, 3],
      [0, 'Design new homepage', 'IN_PROGRESS', 'HIGH', member, 3, null],
      [0, 'Build component library', 'IN_PROGRESS', 'HIGH', manager, 6, null],
      [0, 'Write launch copy', 'TODO', 'MEDIUM', admin, 12, null],
      [0, 'Set up analytics events', 'TODO', 'LOW', null, 15, null],
      [1, 'Fix login crash on Android 12', 'IN_PROGRESS', 'HIGH', member, -3, null],
      [1, 'Offline mode for task lists', 'TODO', 'HIGH', member, -1, null],
      [1, 'Push notification permissions', 'TODO', 'MEDIUM', member, 2, null],
      [1, 'Beta feedback form', 'DONE', 'LOW', manager, -6, 5],
      [1, 'Crash reporting setup', 'DONE', 'MEDIUM', manager, -8, 2],
      [1, 'App store assets', 'TODO', 'MEDIUM', null, 5, null],
      [1, 'Accessibility review', 'TODO', 'MEDIUM', null, 9, null],
      [2, 'Draft onboarding checklist', 'DONE', 'MEDIUM', admin, -5, 1],
      [2, 'Record welcome walkthrough', 'TODO', 'LOW', admin, 14, null],
      [2, 'Kickoff call: Northwind', 'IN_PROGRESS', 'HIGH', member, 1, null],
      [2, 'Kickoff call: Initech', 'TODO', 'MEDIUM', member, 8, null],
      [2, 'Define success metrics', 'DONE', 'HIGH', admin, -12, 4],
    ];
    const extras = {
      'Fix login crash on Android 12': { labels: ['bug', 'android'], checklist: [['Reproduce on a Pixel 6', true], ['Find the failing intent', true], ['Ship the patch', false], ['Verify on beta testers', false]] },
      'Design new homepage': { labels: ['design'], checklist: [['Wireframes', true], ['Visual direction', true], ['Hero section', false], ['Mobile layout', false]] },
      'Offline mode for task lists': { labels: ['feature', 'android'], checklist: [] },
      'Build component library': { labels: ['design', 'frontend'], checklist: [['Buttons and inputs', true], ['Cards and dialogs', false]] },
      'Kickoff call: Northwind': { labels: ['customer'], checklist: [['Send agenda', true], ['Prepare demo', false]] },
      'Accessibility review': { labels: ['a11y'], checklist: [] },
    };
    const created = {};
    for (const [pi, title, status, priority, assignee, due, doneAgo] of taskDefs) {
      const x = extras[title];
      created[title] = await Task.create({
        organizationId, projectId: projects[pi]._id, title, status, priority,
        labels: x?.labels ?? [], checklist: (x?.checklist ?? []).map(([t, done]) => ({ title: t, done })),
        assigneeId: assignee?._id, dueDate: daysFromNow(due), createdBy: manager._id,
        completedAt: status === 'DONE' ? daysFromNow(-(doneAgo ?? 1)) : undefined,
        createdAt: daysFromNow(-14 + Math.floor(Math.random() * 10)),
      });
    }

    const crash = created['Fix login crash on Android 12'];
    for (const [author, body, kind, ago] of [
      [manager, 'created this task', 'event', 6],
      [manager, 'assigned the task to Meera Iyer', 'event', 6],
      [member, 'Reproduced it on a Pixel 6. It only happens when the app resumes from the background.', 'comment', 5],
      [manager, 'Thanks. Can you check whether the new intent filter is involved?', 'comment', 4],
      [member, 'changed status from To do to In progress', 'event', 4],
    ]) {
      await TaskActivity.create({ organizationId, taskId: crash._id, kind, authorId: author._id, body, createdAt: daysFromNow(-ago) });
    }

    const customers = [
      ['Northwind Traders', 'Priya Nair', 'priya@northwind.example', '+91 98765 43210'],
      ['Initech', 'Rahul Verma', 'rahul@initech.example', '+91 91234 56780'],
      ['Umbrella Labs', 'Sara Khan', 'sara@umbrella.example', ''],
    ];
    for (const [company, name, email, phone] of customers) {
      await Customer.create({ organizationId, name, company, email, phone, projectIds: [projects[2]._id], createdBy: admin._id });
    }
    await audit({ organizationId, actor: { id: owner._id, type: 'user', name: owner.name, email: owner.email } },
      { action: 'plan.changed', targetType: 'subscription', targetLabel: 'professional', metadata: { from: 'free', to: 'professional', via: 'seed' } });
    console.log('+ Acme Studio (Professional) created');
  }

  const globex = await makeOrg({
    name: 'Globex Corp', slug: 'globex-corp', plan: 'free',
    people: [{ name: 'Hank Scorpio', email: 'owner@globex.test', role: 'Owner' }],
  });
  if (globex) {
    const { org, users } = globex;
    const p = await Project.create({ organizationId: org._id, name: 'Secret Volcano Lair', memberIds: [users[0]._id], createdBy: users[0]._id });
    await Task.create({ organizationId: org._id, projectId: p._id, title: 'Order more monorail parts', createdBy: users[0]._id, assigneeId: users[0]._id });
    await Customer.create({ organizationId: org._id, name: 'Confidential Client', company: 'Globex Only', createdBy: users[0]._id });
    console.log('+ Globex Corp (Free) created');
  }

  console.log(`\nDemo logins (password ${PASSWORD}):\n  owner@acme.test  admin@acme.test  manager@acme.test  member@acme.test\n  owner@globex.test  (a different tenant: use it to verify isolation)`);
  await disconnectDb();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
