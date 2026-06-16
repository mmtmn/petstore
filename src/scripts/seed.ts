import { loadConfig } from '../config';
import { openDatabase, seedDatabase } from '../db/database';

const config = loadConfig();
const handle = openDatabase(config.dbPath);
seedDatabase(handle.db);
handle.close();

console.log(`Seeded PetCare database at ${config.dbPath}`);
