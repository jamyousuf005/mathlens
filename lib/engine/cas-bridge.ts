/**
 * MathLens Nerdamer CAS Bridge
 * Clean, safe wrapper around nerdamer 2.0 Computer Algebra System.
 * Handles advanced symbolic calculus, expansion, factoring, and exact evaluation.
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports
const nerdamer = require('nerdamer');

export function formatTrigInversesLatex(latex: string): string {
  if (!latex) return '';
  return latex
    .replace(/\\arctan\b/g, '\\tan^{-1}')
    .replace(/\\arcsin\b/g, '\\sin^{-1}')
    .replace(/\\arccos\b/g, '\\cos^{-1}')
    .replace(/\\arccot\b/g, '\\cot^{-1}')
    .replace(/\\arcsec\b/g, '\\sec^{-1}')
    .replace(/\\arccsc\b/g, '\\csc^{-1}')
    .replace(/\\operatorname\{arctan\}/g, '\\tan^{-1}')
    .replace(/\\operatorname\{arcsin\}/g, '\\sin^{-1}')
    .replace(/\\operatorname\{arccos\}/g, '\\cos^{-1}')
    .replace(/\\operatorname\{atan\}/g, '\\tan^{-1}')
    .replace(/\\operatorname\{asin\}/g, '\\sin^{-1}')
    .replace(/\\operatorname\{acos\}/g, '\\cos^{-1}');
}

export function formatTrigInversesText(text: string): string {
  if (!text) return '';
  return text
    .replace(/\b(?:arctan|atan)\b/g, 'tan^-1')
    .replace(/\b(?:arcsin|asin)\b/g, 'sin^-1')
    .replace(/\b(?:arccos|acos)\b/g, 'cos^-1')
    .replace(/\b(?:arccot|acot)\b/g, 'cot^-1')
    .replace(/\b(?:arcsec|asec)\b/g, 'sec^-1')
    .replace(/\b(?:arccsc|acsc)\b/g, 'csc^-1');
}

export interface SymbolicResult {
  text: string;
  latex: string;
}

export interface PolynomialRoot {
  text: string;
  latex: string;
  decimal: number | null;
  residualNorm: number | null;
  verified: boolean;
}

export interface PolynomialRootsResult {
  roots: PolynomialRoot[];
  isComplete: boolean;
  method: 'numeric' | 'symbolic' | 'mixed' | 'unknown';
}

interface ComplexValue {
  real: number;
  imaginary: number;
}

export class CASBridge {
  /**
   * Solve a univariate polynomial and verify every returned candidate by substitution.
   */
  static solvePolynomial(
    expr: string,
    variable: string,
    coefficients: number[]
  ): PolynomialRootsResult {
    try {
      const solutionSet = nerdamer.solve(expr, variable);
      const evaluatedRoots: Array<{ value: ComplexValue; result: PolynomialRoot }> =
        solutionSet.toArray().map((root: { text(): string; toTeX(): string }) => {
          const text = formatTrigInversesText(root.text());
          const real = Number(nerdamer(`realpart(${text}) + 0.0`).evaluate().text());
          const imaginary = Number(nerdamer(`imagpart(${text}) + 0.0`).evaluate().text());
          const decimal = Number.isFinite(real) && Number.isFinite(imaginary) &&
            Math.abs(imaginary) <= 1e-14 * Math.max(1, Math.abs(real))
            ? real
            : null;
          const residualNorm = Number.isFinite(real) && Number.isFinite(imaginary)
            ? normalizedPolynomialResidual(coefficients, { real, imaginary })
            : null;

          return {
            value: { real, imaginary },
            result: {
              text,
              latex: formatTrigInversesLatex(root.toTeX()),
              decimal,
              residualNorm,
              verified: residualNorm !== null && residualNorm <= 1e-9,
            },
          };
        });
      const roots = evaluatedRoots.map(({ result }) => result);
      const method = solutionSet.solutionsType ?? 'unknown';

      return {
        roots,
        isComplete: !solutionSet.partial && solutionSet.solutionForm === 'finite' &&
          hasCompletePolynomialRootCoverage(
            expr,
            variable,
            coefficients,
            evaluatedRoots.map(({ value, result }) => ({ value, text: result.text }))
          ),
        method,
      };
    } catch (err) {
      throw new Error(`Polynomial solving failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /**
   * Symbolically differentiate an expression with respect to a variable
   */
  static differentiate(expr: string, variable: string = 'x'): SymbolicResult {
    try {
      const parsed = nerdamer.diff(expr, variable);
      return {
        text: formatTrigInversesText(parsed.text()),
        latex: formatTrigInversesLatex(parsed.toTeX()),
      };
    } catch (err) {
      throw new Error(`Symbolic differentiation failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /**
   * Symbolically integrate an expression with respect to a variable
   */
  static integrate(expr: string, variable: string = 'x'): SymbolicResult {
    try {
      const parsed = nerdamer.integrate(expr, variable);
      return {
        text: formatTrigInversesText(parsed.text()),
        latex: formatTrigInversesLatex(parsed.toTeX()),
      };
    } catch (err) {
      throw new Error(`Symbolic integration failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /**
   * Symbolically simplify an algebraic expression
   */
  static simplify(expr: string): SymbolicResult {
    try {
      const parsed = nerdamer(expr);
      return {
        text: formatTrigInversesText(parsed.text()),
        latex: formatTrigInversesLatex(parsed.toTeX()),
      };
    } catch (err) {
      throw new Error(`Symbolic simplification failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /**
   * Symbolically factor a polynomial
   */
  static factor(expr: string): SymbolicResult {
    try {
      const parsed = nerdamer.factor(expr);
      return {
        text: parsed.text(),
        latex: parsed.toTeX(),
      };
    } catch (err) {
      throw new Error(`Symbolic factoring failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /**
   * Symbolically evaluate limit of an expression
   */
  static limit(expr: string, variable: string = 'x', value: string = '0'): SymbolicResult {
    try {
      const parsed = nerdamer.limit(expr, variable, value);
      return {
        text: formatTrigInversesText(parsed.text()),
        latex: formatTrigInversesLatex(parsed.toTeX()),
      };
    } catch (err) {
      throw new Error(`Symbolic limit failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /**
   * Symbolically evaluate definite integral via Fundamental Theorem of Calculus
   */
  static defint(
    expr: string,
    variable: string = 'x',
    lower: string = '0',
    upper: string = '1'
  ): {
    antiderivative: SymbolicResult;
    upperSub: SymbolicResult;
    upperVal: SymbolicResult;
    lowerSub: SymbolicResult;
    lowerVal: SymbolicResult;
    result: SymbolicResult;
    decimal: number;
  } {
    try {
      const anti = nerdamer.integrate(expr, variable);
      const subB = nerdamer(anti.text()).sub(variable, upper);
      const evalB = nerdamer(subB.text());
      const subA = nerdamer(anti.text()).sub(variable, lower);
      const evalA = nerdamer(subA.text());
      const diff = nerdamer(`${subB.text()} - (${subA.text()})`);
      const numVal = Number(nerdamer(diff.text()).evaluate().text());

      return {
        antiderivative: {
          text: formatTrigInversesText(anti.text()),
          latex: formatTrigInversesLatex(anti.toTeX()),
        },
        upperSub: {
          text: formatTrigInversesText(subB.text()),
          latex: formatTrigInversesLatex(subB.toTeX()),
        },
        upperVal: {
          text: formatTrigInversesText(evalB.text()),
          latex: formatTrigInversesLatex(evalB.toTeX()),
        },
        lowerSub: {
          text: formatTrigInversesText(subA.text()),
          latex: formatTrigInversesLatex(subA.toTeX()),
        },
        lowerVal: {
          text: formatTrigInversesText(evalA.text()),
          latex: formatTrigInversesLatex(evalA.toTeX()),
        },
        result: {
          text: formatTrigInversesText(diff.text()),
          latex: formatTrigInversesLatex(diff.toTeX()),
        },
        decimal: Number.isFinite(numVal) ? Number(numVal.toFixed(4)) : 0,
      };
    } catch (err) {
      throw new Error(`Symbolic definite integral failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

function normalizedPolynomialResidual(coefficients: number[], root: ComplexValue): number | null {
  if (coefficients.length < 2 || coefficients.some((coefficient) => !Number.isFinite(coefficient))) {
    return null;
  }
  const coefficientScale = coefficients.reduce((scale, coefficient) => Math.max(scale, Math.abs(coefficient)), 0);
  if (coefficientScale === 0) return null;
  const normalizedCoefficients = coefficients.map((coefficient) => coefficient / coefficientScale);
  if (normalizedCoefficients.some((coefficient, index) => coefficients[index] !== 0 && coefficient === 0)) {
    return null;
  }

  let value: ComplexValue = { real: 0, imaginary: 0 };
  let magnitudeBound = 0;
  const rootMagnitude = Math.hypot(root.real, root.imaginary);
  for (let index = normalizedCoefficients.length - 1; index >= 0; index -= 1) {
    value = {
      real: value.real * root.real - value.imaginary * root.imaginary + normalizedCoefficients[index],
      imaginary: value.real * root.imaginary + value.imaginary * root.real,
    };
    magnitudeBound = magnitudeBound * rootMagnitude + Math.abs(normalizedCoefficients[index]);
  }

  const residual = Math.hypot(value.real, value.imaginary);
  const normalized = residual / Math.max(1, magnitudeBound);
  return Number.isFinite(normalized) ? normalized : null;
}

// Nerdamer may return accumulated roots after swallowing a solve error. Compare its candidates
// with the exact square-free degree, which counts distinct roots even when factors repeat.
function hasCompletePolynomialRootCoverage(
  expr: string,
  variable: string,
  coefficients: number[],
  roots: Array<{ value: ComplexValue; text: string }>
): boolean {
  if (coefficients.length === 0 || coefficients.some((coefficient) => !Number.isFinite(coefficient))) return false;
  if (coefficients.every((coefficient) => coefficient === 0)) return false;
  const expectedRootCount = distinctPolynomialRootCount(expr, variable);
  if (expectedRootCount === null || roots.length !== expectedRootCount) return false;

  const seenRoots = new Set<string>();
  for (const root of roots) {
    if (!Number.isFinite(root.value.real) || !Number.isFinite(root.value.imaginary)) return false;
    const key = `${root.value.real},${root.value.imaginary}`;
    if (seenRoots.has(key)) return false;
    seenRoots.add(key);
  }

  const errorBounds = roots.map(({ value }) => polynomialRootErrorBound(coefficients, value));
  if (errorBounds.some((bound) => bound === null)) return false;

  for (let leftIndex = 0; leftIndex < roots.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < roots.length; rightIndex += 1) {
      const left = roots[leftIndex].value;
      const right = roots[rightIndex].value;
      const distance = Math.hypot(left.real - right.real, left.imaginary - right.imaginary);
      const overlapDistance = errorBounds[leftIndex]! + errorBounds[rightIndex]!;
      if (distance <= overlapDistance &&
        (!isExactPolynomialRoot(expr, variable, roots[leftIndex].text) ||
          !isExactPolynomialRoot(expr, variable, roots[rightIndex].text))) {
        return false;
      }
    }
  }

  return true;
}

function polynomialRootErrorBound(coefficients: number[], root: ComplexValue): number | null {
  const coefficientScale = coefficients.reduce((scale, coefficient) => Math.max(scale, Math.abs(coefficient)), 0);
  if (coefficientScale === 0) return null;
  const normalizedCoefficients = coefficients.map((coefficient) => coefficient / coefficientScale);
  if (normalizedCoefficients.some((coefficient, index) => coefficients[index] !== 0 && coefficient === 0)) {
    return null;
  }

  const degree = normalizedCoefficients.length - 1;
  if (degree < 1) return null;
  const leadingCoefficient = Math.abs(normalizedCoefficients[degree]);
  if (leadingCoefficient === 0) return null;

  const rootMagnitude = Math.hypot(root.real, root.imaginary);
  let value: ComplexValue = { real: 0, imaginary: 0 };
  let magnitudeBound = 0;
  for (let index = degree; index >= 0; index -= 1) {
    value = {
      real: value.real * root.real - value.imaginary * root.imaginary + normalizedCoefficients[index],
      imaginary: value.real * root.imaginary + value.imaginary * root.real,
    };
    magnitudeBound = magnitudeBound * rootMagnitude + Math.abs(normalizedCoefficients[index]);
  }
  if (!Number.isFinite(magnitudeBound)) return null;

  const operationError = 16 * degree * Number.EPSILON;
  if (operationError >= 1) return null;
  const residualBound = Math.hypot(value.real, value.imaginary) +
    (operationError / (1 - operationError)) * magnitudeBound;
  const rootRadius = Math.pow(residualBound / leadingCoefficient, 1 / degree);
  const inputRounding = 32 * Number.EPSILON * Math.max(1, rootMagnitude);
  const bound = rootRadius + inputRounding;
  return Number.isFinite(bound) ? bound : null;
}

function distinctPolynomialRootCount(expr: string, variable: string): number | null {
  try {
    const degree = Number(nerdamer.deg(expr, variable).text());
    const derivative = nerdamer.diff(expr, variable);
    const gcd = nerdamer.gcd(expr, derivative.text());
    const repeatedFactorDegree = Number(nerdamer.deg(gcd, variable).text());
    const distinctRootCount = degree - repeatedFactorDegree;
    return Number.isInteger(distinctRootCount) && distinctRootCount >= 0 ? distinctRootCount : null;
  } catch {
    return null;
  }
}

function isExactPolynomialRoot(expr: string, variable: string, root: string): boolean {
  try {
    return nerdamer(expr).sub(variable, root).expand().simplify().isZero();
  } catch {
    return false;
  }
}
