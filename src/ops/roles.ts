import { OPS_ROLES, type OpsRole } from './types';

const ROLE_ALIASES: Record<string, OpsRole> = {
  dono: 'owner',
  owner: 'owner',
  proprietario: 'owner',
  veterinario: 'vet',
  veterinaria: 'vet',
  vet: 'vet',
  clerk: 'clerk',
  caixa: 'clerk',
  atendente: 'clerk',
  balconista: 'clerk',
  delivery: 'delivery',
  entrega: 'delivery',
  fornecedor: 'delivery',
  tutor: 'pet_owner',
  pet_owner: 'pet_owner',
  cliente: 'pet_owner',
  adotante: 'pet_adopter',
  pet_adopter: 'pet_adopter',
};

export function parseOpsRole(value: string | undefined): OpsRole {
  const normalized = (value ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  const role = ROLE_ALIASES[normalized];
  if (role) return role;
  throw new Error(`Invalid role "${value}". Valid roles: ${OPS_ROLES.join(', ')}`);
}

export function roleLabel(role: OpsRole): string {
  switch (role) {
    case 'owner':
      return 'owner';
    case 'vet':
      return 'veterinario';
    case 'clerk':
      return 'atendente/caixa';
    case 'delivery':
      return 'delivery/fornecedor';
    case 'pet_owner':
      return 'tutor de pet';
    case 'pet_adopter':
      return 'adotante';
  }
}

export function rolePrefix(role: OpsRole): string {
  switch (role) {
    case 'owner':
      return 'OWN';
    case 'vet':
      return 'VET';
    case 'clerk':
      return 'CLK';
    case 'delivery':
      return 'DLV';
    case 'pet_owner':
      return 'TUT';
    case 'pet_adopter':
      return 'ADT';
  }
}
