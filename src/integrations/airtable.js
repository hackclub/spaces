import Airtable from 'airtable';
import { config } from '../lib/config.js';

let airtableBase;

const base = (tableName) => {
  airtableBase ??= new Airtable({ apiKey: config.airtable.apiKey }).base(config.airtable.baseId);
  return airtableBase(tableName);
};

const DELETE_BATCH_SIZE = 10;

export const createRecord = async (tableName, fields) => {
  const record = await base(tableName).create(fields);
  return { id: record.id };
};

export const deleteRecords = async (tableName, recordIds) => {
  for (let start = 0; start < recordIds.length; start += DELETE_BATCH_SIZE) {
    await base(tableName).destroy(recordIds.slice(start, start + DELETE_BATCH_SIZE));
  }
};
