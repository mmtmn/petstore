import { createAppServices } from '../app';

const services = createAppServices(':memory:');

try {
  const inventory = services.service.searchInventory({ query: 'racao adulto', species: 'dog' });
  const pets = services.service.listAdoptablePets({ species: 'cat' });
  const triage = services.service.triage('Meu cachorro esta vomitando e nao come desde ontem');

  const appointment = services.service.bookAppointment({
    guardianName: 'Ana Souza',
    phone: '+5511999999999',
    petName: 'Nina',
    species: 'dog',
    reason: 'vomitando e sem comer',
    preferredWindow: 'hoje a tarde',
  });

  console.log(
    JSON.stringify(
      {
        inventoryMatches: inventory.length,
        adoptableCats: pets.length,
        triagePriority: triage.priority,
        appointmentId: appointment.appointment.id,
      },
      null,
      2,
    ),
  );
} finally {
  services.handle.close();
}
