import mongoose from 'mongoose';
import { tenantPlugin } from '../db/tenantPlugin.js';

const { Schema } = mongoose;

export const oid = (ref, extra = {}) => ({ type: Schema.Types.ObjectId, ref, ...extra });

// Every schema: timestamps, clean JSON (id instead of _id, secrets never serialised).
export function makeSchema(definition, { tenant = false, timestamps = true } = {}) {
  const schema = new Schema(definition, { timestamps });
  schema.set('toJSON', {
    transform(_doc, ret) {
      ret.id = String(ret._id);
      delete ret._id;
      delete ret.__v;
      delete ret.passwordHash;
      delete ret.tokenHash;
      delete ret.keyHash;
      delete ret.twoFactor;
      return ret;
    },
  });
  if (tenant) schema.plugin(tenantPlugin, tenant === true ? {} : tenant);
  return schema;
}

export const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);
