import type { Priority, TriageResult } from './types';

const DISCLAIMER =
  'Esta triagem nao substitui avaliacao veterinaria. Em sinais graves ou piora rapida, procure atendimento emergencial imediatamente.';

const EMERGENCY_PATTERNS = [
  /dificuldade (para )?respirar/i,
  /respira(?:ndo)? mal/i,
  /convuls/i,
  /desmai/i,
  /colaps/i,
  /sangramento intenso/i,
  /atropel/i,
  /envenen|veneno|xilitol|chocolate/i,
  /nao consegue urinar|nao urina/i,
  /barriga inchada/i,
  /parto.*problema/i,
];

const URGENT_PATTERNS = [
  /vomit/i,
  /diarreia.*sangue|sangue.*diarreia/i,
  /sem comer|nao come/i,
  /muita dor|dor forte/i,
  /mancando|claudica/i,
  /febre/i,
  /coceira intensa/i,
  /ferida/i,
  /olho.*fechado|secrecao no olho/i,
];

function collectMatches(text: string, patterns: RegExp[]): string[] {
  return patterns.flatMap((pattern) => {
    const match = text.match(pattern);
    return match?.[0] ? [match[0]] : [];
  });
}

function priorityFromMatches(emergency: string[], urgent: string[]): Priority {
  if (emergency.length > 0) return 'emergency';
  if (urgent.length > 0) return 'urgent';
  return 'routine';
}

export function triageSymptoms(description: string): TriageResult {
  const text = description.trim();
  if (text.length < 3) {
    return {
      priority: 'routine',
      summary: 'Descricao insuficiente para triagem automatica.',
      redFlags: [],
      recommendedAction: 'Pedir mais detalhes: especie, idade, sintomas, duracao e se houve ingestao de algo incomum.',
      disclaimer: DISCLAIMER,
    };
  }

  const emergencyMatches = collectMatches(text, EMERGENCY_PATTERNS);
  const urgentMatches = collectMatches(text, URGENT_PATTERNS);
  const priority = priorityFromMatches(emergencyMatches, urgentMatches);

  if (priority === 'emergency') {
    return {
      priority,
      summary: 'Foram identificados sinais compativeis com emergencia veterinaria.',
      redFlags: emergencyMatches,
      recommendedAction:
        'Orientar atendimento emergencial agora. Nao aguardar horario comercial; avisar a equipe veterinaria imediatamente.',
      disclaimer: DISCLAIMER,
    };
  }

  if (priority === 'urgent') {
    return {
      priority,
      summary: 'Foram identificados sinais que merecem atendimento veterinario prioritario.',
      redFlags: urgentMatches,
      recommendedAction:
        'Oferecer encaixe no mesmo dia ou proximo horario disponivel. Se houver piora, tratar como emergencia.',
      disclaimer: DISCLAIMER,
    };
  }

  return {
    priority,
    summary: 'Nao foram detectados sinais criticos nas regras de triagem.',
    redFlags: [],
    recommendedAction:
      'Agendar consulta de rotina e coletar detalhes adicionais antes de confirmar o horario.',
    disclaimer: DISCLAIMER,
  };
}
