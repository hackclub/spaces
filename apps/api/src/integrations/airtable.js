import Airtable from 'airtable';
import { config } from '../lib/config.js';

let airtableBase;

const base = (tableName) => {
  airtableBase ??= new Airtable({ apiKey: config.airtable.apiKey }).base(config.airtable.baseId);
  return airtableBase(tableName);
};

const DELETE_BATCH_SIZE = 10;

const plain = (record) => ({ id: record.id, fields: { ...record.fields } });

export const createRecord = async (tableName, fields) => plain(await base(tableName).create(fields));

export const listRecords = async (tableName) => (await base(tableName).select({ pageSize: 100 }).all()).map(plain);

export const updateRecord = async (tableName, recordId, fields) =>
  plain(await base(tableName).update(recordId, fields));

export const deleteRecords = async (tableName, recordIds) => {
  for (let start = 0; start < recordIds.length; start += DELETE_BATCH_SIZE) {
    await base(tableName).destroy(recordIds.slice(start, start + DELETE_BATCH_SIZE));
  }
};
