import { describe, expect, it } from 'vitest';
import { aiPersona } from '@/config/config/ai-config';

describe('aiPersona', () => {
  it('is a non-empty prompt string', () => {
    expect(typeof aiPersona).toBe('string');
    expect(aiPersona.trim().length).toBeGreaterThan(0);
  });

  it('describes both the personality and the engineering rule sections', () => {
    expect(aiPersona).toContain('PERSONALITY & TONE RULES:');
    expect(aiPersona).toContain('ENGINEERING RULES:');
  });

  it('names the target stack it specializes in', () => {
    for (const tech of ['Next.js', 'TypeScript', 'Tailwind CSS', 'Node.js', 'Supabase']) {
      expect(aiPersona).toContain(tech);
    }
  });

  it("instructs the model to avoid 'any' and to stay conversational", () => {
    expect(aiPersona).toContain("completely avoid 'any'");
    expect(aiPersona).toContain('TALK LIKE A PEER');
  });
});
