import { loadConfig } from './config';
import { openDatabase, seedDatabase, type DatabaseHandle } from './db/database';
import { PetcareRepository } from './domain/repository';
import { PetcareService } from './domain/service';

export interface AppServices {
  handle: DatabaseHandle;
  service: PetcareService;
}

export function createAppServices(dbPath = loadConfig().dbPath): AppServices {
  const handle = openDatabase(dbPath);
  seedDatabase(handle.db);
  const repo = new PetcareRepository(handle.db);
  return {
    handle,
    service: new PetcareService(repo),
  };
}
