import { afterEach, describe, expect, test } from 'bun:test';
import { makeTestServices } from './helpers';

let current: ReturnType<typeof makeTestServices> | null = null;

function services() {
  current = makeTestServices();
  return current.service;
}

afterEach(() => {
  current?.handle.close();
  current = null;
});

describe('PetcareService', () => {
  test('searchInventory ranks relevant in-stock products', () => {
    const service = services();
    const matches = service.searchInventory({ query: 'racao sensivel', species: 'dog' });
    expect(matches[0]?.id).toBe('prod-dog-food-sensitive');
  });

  test('createAdoptionLead marks pet as pending and creates staff notification', () => {
    const service = services();
    const result = service.createAdoptionLead({
      petId: 'pet-luna',
      guardianName: 'Ana Souza',
      phone: '+55 11 99999-9999',
      housing: 'apartamento com area externa',
      experience: 'ja tive cachorro por 10 anos',
      notes: 'Pode visitar no sabado',
    });

    expect(result.lead.petId).toBe('pet-luna');
    expect(result.pet.status).toBe('pending');
    expect(result.notification.audience).toBe('adoption');
    expect(service.listAdoptablePets({ species: 'dog' }).some((pet) => pet.id === 'pet-luna')).toBe(false);
  });

  test('bookAppointment uses triage priority and notifies veterinary team', () => {
    const service = services();
    const result = service.bookAppointment({
      guardianName: 'Bruno Lima',
      phone: '+5511888888888',
      petName: 'Thor',
      species: 'dog',
      reason: 'vomitando e sem comer',
      preferredWindow: 'hoje de manha',
    });

    expect(result.appointment.priority).toBe('urgent');
    expect(result.notification.audience).toBe('veterinary');
  });

  test('reserveProducts reduces stock when quote is available', () => {
    const service = services();
    const before = service.searchInventory({ query: 'areia', species: 'cat' })[0];
    expect(before?.stockQty).toBe(25);

    const result = service.reserveProducts([{ productId: 'prod-cat-litter', quantity: 2 }], {
      name: 'Carla Mendes',
      phone: '+5511777777777',
    });

    expect(result.quote.totalCents).toBe(9980);
    const after = service.searchInventory({ query: 'areia', species: 'cat' })[0];
    expect(after?.stockQty).toBe(23);
  });

  test('reserveProducts rejects unavailable quantities without reducing stock', () => {
    const service = services();
    expect(() =>
      service.reserveProducts([{ productId: 'prod-rabbit-hay', quantity: 99 }], {
        name: 'Carla Mendes',
        phone: '+5511777777777',
      }),
    ).toThrow('unavailable');

    const after = service.searchInventory({ query: 'feno', species: 'rabbit' })[0];
    expect(after?.stockQty).toBe(6);
  });

  test('lists inventory snapshot by lowest stock first', () => {
    const service = services();
    const snapshot = service.listInventorySnapshot(2);

    expect(snapshot.map((item) => item.id)).toEqual(['prod-rabbit-hay', 'prod-flea-combo']);
  });
});
