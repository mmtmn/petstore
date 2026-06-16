import { createOpsSql, PostgresOpsStore } from './postgres';
import { OpsService } from './service';

export function createOpsService(url = process.env.PETCARE_POSTGRES_URL): OpsService {
  return new OpsService(new PostgresOpsStore(createOpsSql(url)));
}

export { OPS_ROLES } from './types';
export type { OpsRole } from './types';
