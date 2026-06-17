import type { Priority, TriageResult } from './types';

const DISCLAIMER =
  'Esta triagem não substitui avaliação veterinária. Em sinais graves ou piora rápida, procure atendimento emergencial imediatamente.';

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
      summary: 'Descrição insuficiente para triagem automática.',
      redFlags: [],
      recommendedAction: 'Pedir mais detalhes: espécie, idade, sintomas, duração e se houve ingestão de algo incomum.',
      disclaimer: DISCLAIMER,
    };
  }

  const emergencyMatches = collectMatches(text, EMERGENCY_PATTERNS);
  const urgentMatches = collectMatches(text, URGENT_PATTERNS);
  const priority = priorityFromMatches(emergencyMatches, urgentMatches);

  if (priority === 'emergency') {
    return {
      priority,
      summary: 'Foram identificados sinais compatíveis com emergência veterinária.',
      redFlags: emergencyMatches,
      recommendedAction:
        'Orientar atendimento emergencial agora. Não aguardar horário comercial; avisar a equipe veterinária imediatamente.',
      disclaimer: DISCLAIMER,
    };
  }

  if (priority === 'urgent') {
    return {
      priority,
      summary: 'Foram identificados sinais que merecem atendimento veterinário prioritário.',
      redFlags: urgentMatches,
      recommendedAction:
        'Oferecer encaixe no mesmo dia ou próximo horário disponível. Se houver piora, tratar como emergência.',
      disclaimer: DISCLAIMER,
    };
  }

  return {
    priority,
    summary: 'Não foram detectados sinais críticos nas regras de triagem.',
    redFlags: [],
    recommendedAction:
      'Agendar consulta de rotina e coletar detalhes adicionais antes de confirmar o horário.',
    disclaimer: DISCLAIMER,
  };
}
