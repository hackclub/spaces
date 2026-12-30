import { config } from '../lib/config.js';

let airtableBase;

const table = async (tableName) => {
  if (!airtableBase) {
    const { default: Airtable } = await import('airtable');
    airtableBase ??= new Airtable({ apiKey: config.airtable.apiKey }).base(config.airtable.baseId);
  }
  return airtableBase(tableName);
};

const DELETE_BATCH_SIZE = 10;

const plain = (record) => ({ id: record.id, fields: { ...record.fields } });

export const createRecord = async (tableName, fields) => plain(await (await table(tableName)).create(fields));

export const listRecords = async (tableName) =>
  (await (await table(tableName)).select({ pageSize: 100 }).all()).map(plain);

export const updateRecord = async (tableName, recordId, fields) =>
  plain(await (await table(tableName)).update(recordId, fields));

export const deleteRecords = async (tableName, recordIds) => {
  const records = await table(tableName);
  for (let start = 0; start < recordIds.length; start += DELETE_BATCH_SIZE) {
    await records.destroy(recordIds.slice(start, start + DELETE_BATCH_SIZE));
  }
};
