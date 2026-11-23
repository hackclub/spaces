import Airtable from 'airtable';
import { config } from '../lib/config.js';

const airtable = new Airtable({
  apiKey: config.airtable.apiKey,
});

const base = airtable.base(config.airtable.baseId);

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
