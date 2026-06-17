import { OPS_ROLES, type OpsRole } from './types';

const ROLE_ALIASES: Record<string, OpsRole> = {
  dono: 'owner',
  owner: 'owner',
  proprietario: 'owner',
  proprietário: 'owner',
  veterinario: 'vet',
  veterinário: 'vet',
  veterinaria: 'vet',
  veterinária: 'vet',
  vet: 'vet',
  clerk: 'clerk',
  caixa: 'clerk',
  atendente: 'clerk',
  balconista: 'clerk',
  delivery: 'delivery',
  entrega: 'delivery',
  entregador: 'delivery',
  fornecedor: 'delivery',
  tutor: 'pet_owner',
  pet_owner: 'pet_owner',
  cliente: 'pet_owner',
  responsavel: 'pet_owner',
  responsável: 'pet_owner',
  responsavel_pelo_animal_de_estimacao: 'pet_owner',
  responsavel_por_animal_de_estimacao: 'pet_owner',
  animal_de_estimacao: 'pet_owner',
  adotante: 'pet_adopter',
  pet_adopter: 'pet_adopter',
};

export function parseOpsRole(value: string | undefined): OpsRole {
  const normalized = (value ?? '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  const role = ROLE_ALIASES[normalized];
  if (role) return role;
  throw new Error(`Invalid role "${value}". Valid roles: ${OPS_ROLES.join(', ')}`);
}

export function roleLabel(role: OpsRole): string {
  switch (role) {
    case 'owner':
      return 'proprietário';
    case 'vet':
      return 'veterinário';
    case 'clerk':
      return 'atendente';
    case 'delivery':
      return 'entregador';
    case 'pet_owner':
      return 'responsável pelo animal de estimação';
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
      return 'RAE';
    case 'pet_adopter':
      return 'ADT';
  }
}
