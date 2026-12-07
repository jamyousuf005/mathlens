import nerdamer from 'nerdamer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { solveMathProblem } from '../../lib/engine/solver';

describe('solver correctness regressions', () => {
  afterEach(() => vi.restoreAllMocks());

  it('reports an inconsistent rank-deficient 3x3 system as having no solution', () => {
    const result = solveMathProblem(
      'x + y + z = 1, 2x + 2y + 2z = 3, 3x + 3y + 3z = 4'
    );

    expect(result.success).toBe(true);
    expect(result.finalAnswerPlain).toBe('No solution (inconsistent system)');
  });

  it('keeps a consistent rank-deficient 3x3 system classified as dependent', () => {
    const result = solveMathProblem(
      'x + y + z = 1, 2x + 2y + 2z = 2, 3x + 3y + 3z = 3'
    );

    expect(result.success).toBe(true);
    expect(result.finalAnswerPlain).toBe('Infinitely many solutions (dependent system)');
  });

  it('preserves distinct close roots when solving a polynomial inequality', () => {
    const result = solveMathProblem('x*(x-0.0000000001)>0');

    expect(result.success).toBe(true);
    expect(result.roots).toEqual([0, 1e-10]);
    expect(result.finalAnswerPlain).toContain('1/10000000000');
  });

  it('rejects a verified but incomplete polynomial root set', () => {
    vi.spyOn(nerdamer, 'solve').mockReturnValue({
      toArray: () => [{ text: () => '1', toTeX: () => '1' }],
      partial: false,
      solutionForm: 'finite',
      solutionsType: 'symbolic',
    } as never);

    const result = solveMathProblem('x^3 - 1 = 0');

    expect(result.success).toBe(false);
    expect(result.problemType).toBe('Unsupported');
    expect(result.error).toContain('complete root set');
  });

  it('does not mistake an omitted close root for a repeated root', () => {
    vi.spyOn(nerdamer, 'solve').mockReturnValue({
      toArray: () => [{ text: () => '0', toTeX: () => '0' }],
      partial: false,
      solutionForm: 'finite',
      solutionsType: 'symbolic',
    } as never);

    const result = solveMathProblem('x*(x-0.0000000000001)>0');

    expect(result.success).toBe(false);
    expect(result.problemType).toBe('Unsupported');
    expect(result.error).toContain('verify all critical points');
  });

  it('rejects near-duplicate symbolic roots as incomplete coverage', () => {
    vi.spyOn(nerdamer, 'solve').mockReturnValue({
      toArray: () => [
        { text: () => '1', toTeX: () => '1' },
        { text: () => '1.00000000001', toTeX: () => '1.00000000001' },
        { text: () => '1.00000000002', toTeX: () => '1.00000000002' },
      ],
      partial: false,
      solutionForm: 'finite',
      solutionsType: 'symbolic',
    } as never);

    const result = solveMathProblem('x^3 - 1 = 0');

    expect(result.success).toBe(false);
    expect(result.problemType).toBe('Unsupported');
    expect(result.error).toContain('complete root set');
  });

  it('counts a repeated root once when checking distinct-root completeness', () => {
    vi.spyOn(nerdamer, 'solve').mockReturnValue({
      toArray: () => [
        { text: () => '1', toTeX: () => '1' },
        { text: () => '1.00000001', toTeX: () => '1.00000001' },
        { text: () => '1.00000002', toTeX: () => '1.00000002' },
      ],
      partial: false,
      solutionForm: 'finite',
      solutionsType: 'symbolic',
    } as never);

    const result = solveMathProblem('(x-1)^3=0');

    expect(result.success).toBe(false);
    expect(result.problemType).toBe('Unsupported');
    expect(result.error).toContain('complete root set');
  });

  it('rejects an approximate duplicate near a repeated root in a mixed-root polynomial', () => {
    vi.spyOn(nerdamer, 'solve').mockReturnValue({
      toArray: () => [
        { text: () => '1', toTeX: () => '1' },
        { text: () => '1.00000001', toTeX: () => '1.00000001' },
      ],
      partial: false,
      solutionForm: 'finite',
      solutionsType: 'symbolic',
    } as never);

    const result = solveMathProblem('(x-1)^2*(x-2)=0');

    expect(result.success).toBe(false);
    expect(result.problemType).toBe('Unsupported');
    expect(result.error).toContain('complete root set');
  });

  it('rejects roots that only pass verification because coefficients are tiny', () => {
    vi.spyOn(nerdamer, 'solve').mockReturnValue({
      toArray: () => [
        { text: () => '0', toTeX: () => '0' },
        { text: () => '2', toTeX: () => '2' },
        { text: () => '-2', toTeX: () => '-2' },
      ],
      partial: false,
      solutionForm: 'finite',
      solutionsType: 'symbolic',
    } as never);

    const result = solveMathProblem('0.00000000000000000001*(x^3-1)=0');

    expect(result.success).toBe(false);
    expect(result.problemType).toBe('Unsupported');
    expect(result.error).toMatch(/complete root set|failed substitution verification/i);
  });

  it('accepts a complete cubic root set containing non-real roots', () => {
    const result = solveMathProblem('x^3 - 1 = 0');

    expect(result.success).toBe(true);
    expect(result.roots).toEqual([1]);
    expect(result.isVerified).toBe(true);
  });
});
