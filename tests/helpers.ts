import { openDatabase, seedDatabase, type DatabaseHandle } from '../src/db/database';
import { PetcareRepository } from '../src/domain/repository';
import { PetcareService } from '../src/domain/service';

export function makeTestServices(): { handle: DatabaseHandle; service: PetcareService } {
  const handle = openDatabase(':memory:');
  seedDatabase(handle.db);
  return {
    handle,
    service: new PetcareService(new PetcareRepository(handle.db)),
  };
}
