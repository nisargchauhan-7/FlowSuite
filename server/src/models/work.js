import { makeSchema, model, oid } from './base.js';

export const PROJECT_STATUSES = ['ACTIVE', 'ON_HOLD', 'COMPLETED', 'ARCHIVED'];
export const TASK_STATUSES = ['TODO', 'IN_PROGRESS', 'DONE'];
export const TASK_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH'];

// Checklist items serialise with an `id` like every other document.
const checklistItemSchema = makeSchema(
  { title: { type: String, required: true, trim: true, maxlength: 120 }, done: { type: Boolean, default: false } },
  { timestamps: false },
);

const projectSchema = makeSchema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: '', maxlength: 2000 },
    status: { type: String, enum: PROJECT_STATUSES, default: 'ACTIVE' },
    dueDate: Date,
    memberIds: [oid('User')],
    createdBy: oid('User', { required: true }),
    archivedAt: Date,
  },
  { tenant: true },
);
projectSchema.index({ organizationId: 1, status: 1, createdAt: -1 });
projectSchema.index({ organizationId: 1, memberIds: 1 });
export const Project = model('Project', projectSchema);

const taskSchema = makeSchema(
  {
    projectId: oid('Project', { required: true }),
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, default: '', maxlength: 4000 },
    status: { type: String, enum: TASK_STATUSES, default: 'TODO' },
    priority: { type: String, enum: TASK_PRIORITIES, default: 'MEDIUM' },
    assigneeId: oid('User'),
    dueDate: Date,
    completedAt: Date,
    createdBy: oid('User', { required: true }),
    // Subtasks: a simple checklist inside the task.
    checklist: {
      type: [checklistItemSchema],
      default: [],
      validate: [(v) => v.length <= 30, 'A task can have at most 30 checklist items'],
    },
    labels: {
      type: [{ type: String, trim: true, lowercase: true, maxlength: 24 }],
      default: [],
      validate: [(v) => v.length <= 6, 'A task can have at most 6 labels'],
    },
  },
  { tenant: true },
);
taskSchema.index({ organizationId: 1, projectId: 1, status: 1 });
taskSchema.index({ organizationId: 1, assigneeId: 1, status: 1 });
taskSchema.index({ organizationId: 1, labels: 1 });
export const Task = model('Task', taskSchema);

// One timeline per task: people's comments and automatic "who changed what" events.
const taskActivitySchema = makeSchema(
  {
    taskId: oid('Task', { required: true }),
    kind: { type: String, enum: ['comment', 'event'], required: true },
    authorId: oid('User'),
    authorName: String, // set instead of authorId when an API key made the change
    body: { type: String, required: true, maxlength: 2000 },
  },
  { tenant: true },
);
taskActivitySchema.index({ organizationId: 1, taskId: 1, createdAt: 1 });
export const TaskActivity = model('TaskActivity', taskActivitySchema);

// A person's saved task filters ("my overdue", "label: bug"), private to them.
const savedFilterSchema = makeSchema(
  {
    userId: oid('User', { required: true }),
    name: { type: String, required: true, trim: true, maxlength: 40 },
    query: {
      q: { type: String, default: '', maxlength: 100 },
      status: { type: String, default: '' },
      scope: { type: String, default: '' },
      label: { type: String, default: '', maxlength: 24 },
    },
  },
  { tenant: true },
);
savedFilterSchema.index({ organizationId: 1, userId: 1, createdAt: 1 });
export const SavedFilter = model('SavedFilter', savedFilterSchema);

const customerSchema = makeSchema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, trim: true, lowercase: true, maxlength: 200, default: '' },
    phone: { type: String, trim: true, maxlength: 40, default: '' },
    company: { type: String, trim: true, maxlength: 120, default: '' },
    notes: { type: String, default: '', maxlength: 4000 },
    status: { type: String, enum: ['ACTIVE', 'ARCHIVED'], default: 'ACTIVE' },
    projectIds: [oid('Project')],
    createdBy: oid('User', { required: true }),
  },
  { tenant: true },
);
customerSchema.index({ organizationId: 1, status: 1, createdAt: -1 });
export const Customer = model('Customer', customerSchema);
