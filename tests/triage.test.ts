import { expect, test } from 'bun:test';
import { triageSymptoms } from '../src/domain/triage';

test('triage detects emergency symptoms', () => {
  const result = triageSymptoms('Meu gato ingeriu veneno e esta com dificuldade para respirar');
  expect(result.priority).toBe('emergency');
  expect(result.redFlags.length).toBeGreaterThan(0);
  expect(result.recommendedAction).toContain('emergencial');
});

test('triage detects urgent symptoms', () => {
  const result = triageSymptoms('Meu cachorro esta vomitando e nao come desde ontem');
  expect(result.priority).toBe('urgent');
  expect(result.recommendedAction).toContain('mesmo dia');
});

test('triage treats vague low-risk messages as routine', () => {
  const result = triageSymptoms('Quero marcar vacina anual');
  expect(result.priority).toBe('routine');
});
