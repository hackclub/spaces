import Airtable from 'airtable';
import { config } from '../lib/config.js';

const airtable = new Airtable({
  apiKey: config.airtable.apiKey,
});

const base = airtable.base(config.airtable.baseId);

export const getAllRecords = async (tableName) => {
  try {
    const records = await base(tableName).select().all();
    return records.map(record => ({
      id: record.id,
      fields: record.fields,
      createdTime: record._rawJson.createdTime
    }));
  } catch (error) {
    console.error(`Error fetching records from ${tableName}:`, error);
    throw error;
  }
};

export const createRecord = async (tableName, fields) => {
  try {
    const record = await base(tableName).create(fields);
    return {
      id: record.id,
      fields: record.fields,
      createdTime: record._rawJson.createdTime
    };
  } catch (error) {
    console.error(`Error creating record in ${tableName}:`, error);
    throw error;
  }
};

export const updateRecord = async (tableName, recordId, fields) => {
  try {
    const record = await base(tableName).update(recordId, fields);
    return {
      id: record.id,
      fields: record.fields,
      createdTime: record._rawJson.createdTime
    };
  } catch (error) {
    console.error(`Error updating record in ${tableName}:`, error);
    throw error;
  }
};

export const deleteRecord = async (tableName, recordId) => {
  try {
    const deletedRecord = await base(tableName).destroy(recordId);
    return { id: deletedRecord.id, deleted: true };
  } catch (error) {
    console.error(`Error deleting record from ${tableName}:`, error);
    throw error;
  }
};

export const findRecords = async (tableName, filterFormula = '', sort = []) => {
  try {
    const records = await base(tableName).select({
      filterByFormula: filterFormula,
      sort: sort
    }).all();
    
    return records.map(record => ({
      id: record.id,
      fields: record.fields,
      createdTime: record._rawJson.createdTime
    }));
  } catch (error) {
    console.error(`Error finding records in ${tableName}:`, error);
    throw error;
  }
};

export const findRecord = (tableName, recordId) => base(tableName).find(recordId);

export { base };
export default airtable;
