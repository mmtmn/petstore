import { createOpsSql, PostgresOpsStore } from './postgres';
import { OpsService } from './service';

export function createOpsService(url = process.env.PETCARE_POSTGRES_URL, seed = process.env.PETCARE_SIM_SEED): OpsService {
  return new OpsService(new PostgresOpsStore(createOpsSql(url)), seed);
}

export { OPS_ROLES } from './types';
export type { OpsRole } from './types';
