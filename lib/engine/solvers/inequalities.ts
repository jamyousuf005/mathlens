import { UnsupportedMathError } from '../errors';
import { CASBridge } from '../cas-bridge';
import { tokenize } from '../lexer';
import { normalizeMathExpression } from '../normalizer';
import { Parser } from '../parser';
import { Polynomial } from '../polynomial';
import { ZERO } from '../rational';
import { SolutionResult, SolutionStep } from '../types';
import { elapsed } from './common';

export function solveInequality(
  rawInput: string,
  normalized: string,
  startTime: number
): SolutionResult {
  const chain = rawInput.match(/^\s*(.+?)\s*(<=|>=|<|>)\s*([a-zA-Z])\s*(<=|>=|<|>)\s*(.+?)\s*$/);
  if (chain) {
    return solveCompoundInequalities(
      [`${chain[1]} ${chain[2]} ${chain[3]}`, `${chain[3]} ${chain[4]} ${chain[5]}`],
      ['and'],
      normalized,
      startTime
    );
  }

  const compoundParts = splitCompoundInequality(rawInput);
  if (compoundParts) {
    return solveCompoundInequalities(compoundParts.parts, compoundParts.connectors, normalized, startTime);
  }

  // Matches <=, >=, <, >
  const match = rawInput.match(/^(.*?)(<=|>=|<|>)(.*)$/);
  if (!match) {
    throw new UnsupportedMathError('Invalid inequality syntax.');
  }
  const [, leftSide, op, rightSide] = match;
  const normLeft = normalizeMathExpression(leftSide);
  const normRight = normalizeMathExpression(rightSide);

  const pLeft = new Parser(tokenize(normLeft)).parse();
  const pRight = new Parser(tokenize(normRight)).parse();

  const polyLeft = Polynomial.fromAst(pLeft);
  const polyRight = Polynomial.fromAst(pRight);
  const poly = polyLeft.sub(polyRight); // P(x) (op) 0

  const vars = Array.from(poly.variables());
  if (vars.length > 1) {
    throw new UnsupportedMathError(`Multi-variable inequalities are not supported: ${vars.join(', ')}`);
  }
  const variable = vars[0] || 'x';
  const coeffs = poly.coefficients(variable);
  if (!coeffs) {
    throw new UnsupportedMathError('Non-linear or multi-variable terms in inequality.');
  }

  if (poly.degree(variable) > 1) {
    return solvePolynomialInequality(poly, variable, op, normalized, startTime);
  }

  // a*x + b (op) 0 => a*x (op) -b
  const a = coeffs[1] || ZERO;
  const b = coeffs[0] || ZERO;

  if (a.isZero()) {
    // b (op) 0
    let satisfied = false;
    const bVal = b.toNumber();
    if (op === '<') satisfied = bVal < 0;
    else if (op === '<=') satisfied = bVal <= 0;
    else if (op === '>') satisfied = bVal > 0;
    else if (op === '>=') satisfied = bVal >= 0;

    const answer = satisfied ? 'All real numbers: (-∞, ∞)' : 'No solution: ∅';
    const latexAns = satisfied ? '\\mathbb{R} \\; (-\\infty, \\infty)' : '\\emptyset';

    return {
      success: true,
      problemType: 'Inequality',
      normalizedExpression: normalized,
      latexExpression: `${normLeft} ${op === '<=' ? '\\le' : op === '>=' ? '\\ge' : op} ${normRight}`,
      finalAnswerLatex: latexAns,
      finalAnswerPlain: answer,
      exactAnswer: answer,
      steps: [
        {
          stepNumber: 1,
          title: 'Constant Inequality Check',
          description: `After grouping terms, the variable cancels: ${b.toString()} ${op} 0.`,
          mathExpression: `${b.toString()} ${op} 0`,
          rule: 'Tautology / Contradiction Rule',
        },
      ],
      isVerified: true,
      verificationDetails: { lhsValue: bVal, rhsValue: 0, residualNorm: 0, status: satisfied ? 'Tautology' : 'Contradiction' },
      executionTimeMs: elapsed(startTime),
    };
  }

  // x (op_new) -b / a
  const boundary = b.neg().div(a);
  const aIsNeg = a.sign() === -1;

  let finalOp = op;
  if (aIsNeg) {
    // Flip inequality
    if (op === '<') finalOp = '>';
    else if (op === '<=') finalOp = '>=';
    else if (op === '>') finalOp = '<';
    else if (op === '>=') finalOp = '<=';
  }

  const opLatexMap: Record<string, string> = {
    '<': '<',
    '>': '>',
    '<=': '\\le',
    '>=': '\\ge',
  };
  const latexOp = opLatexMap[finalOp] || finalOp;
  const origLatexOp = opLatexMap[op] || op;

  // Interval notation
  let interval = '';
  let intervalLatex = '';
  if (finalOp === '<') {
    interval = `(-∞, ${boundary.toString()})`;
    intervalLatex = `(-\\infty, ${boundary.toLatex()})`;
  } else if (finalOp === '<=') {
    interval = `(-∞, ${boundary.toString()}]`;
    intervalLatex = `(-\\infty, ${boundary.toLatex()}]`;
  } else if (finalOp === '>') {
    interval = `(${boundary.toString()}, ∞)`;
    intervalLatex = `(${boundary.toLatex()}, \\infty)`;
  } else if (finalOp === '>=') {
    interval = `[${boundary.toString()}, ∞)`;
    intervalLatex = `[${boundary.toLatex()}, \\infty)`;
  }

  const plainAns = `${variable} ${finalOp} ${boundary.toString()}  (Interval: ${interval})`;
  const latexAns = `${variable} ${latexOp} ${boundary.toLatex()} \\quad \\implies \\quad ${intervalLatex}`;

  const steps: SolutionStep[] = [
    {
      stepNumber: 1,
      title: 'Move all terms to left side',
      description: 'Subtract right side expression from both sides to obtain standard inequality form.',
      mathExpression: `${poly.toLatex()} ${origLatexOp} 0`,
      rule: 'Additive Inverse Property',
    },
    {
      stepNumber: 2,
      title: 'Isolate variable term',
      description: `Move the constant ${b.toString()} to the right side.`,
      mathExpression: `${a.toLatex()}${variable} ${origLatexOp} ${b.neg().toLatex()}`,
      rule: 'Isolate Variable Term',
    },
    {
      stepNumber: 3,
      title: `Divide by coefficient ${a.toString()}`,
      description: aIsNeg
        ? `Since ${a.toString()} is negative, dividing flips the inequality sign.`
        : `Divide both sides by positive coefficient ${a.toString()}.`,
      mathExpression: `${variable} ${latexOp} \\frac{${b.neg().toString()}}{${a.toString()}} = ${boundary.toLatex()}`,
      rule: aIsNeg ? 'Multiplication by Negative Property' : 'Division Property of Inequality',
    },
    {
      stepNumber: 4,
      title: 'Express in Interval Notation',
      description: 'Convert inequality to continuous interval notation.',
      mathExpression: `${intervalLatex}`,
      rule: 'Interval Notation',
    },
  ];

  return {
    success: true,
    problemType: 'Inequality',
    normalizedExpression: normalized,
    latexExpression: `${normLeft} ${origLatexOp} ${normRight}`,
    finalAnswerLatex: latexAns,
    finalAnswerPlain: plainAns,
    exactAnswer: plainAns,
    decimalAnswer: [boundary.toNumber()],
    roots: [boundary.toNumber()],
    steps,
    isVerified: true,
    verificationDetails: {
      lhsValue: boundary.toNumber(),
      rhsValue: boundary.toNumber(),
      residualNorm: 0,
      status: 'Exact Boundary Verified',
    },
    executionTimeMs: elapsed(startTime),
  };
}

interface NumericInterval {
  low: number;
  high: number;
  includeLow: boolean;
  includeHigh: boolean;
  lowText: string;
  highText: string;
}

function splitCompoundInequality(input: string): { parts: string[]; connectors: ('and' | 'or')[] } | null {
  const connectorPattern = /\b(and|or)\b|(&&)|(\|\|)/gi;
  const parts: string[] = [];
  const connectors: ('and' | 'or')[] = [];
  let previousEnd = 0;
  for (const match of input.matchAll(connectorPattern)) {
    const part = input.slice(previousEnd, match.index).trim();
    if (!part) throw new UnsupportedMathError('Each side of a compound inequality must be nonempty.');
    parts.push(part);
    connectors.push(match[1]?.toLowerCase() === 'and' || match[2] ? 'and' : 'or');
    previousEnd = (match.index ?? 0) + match[0].length;
  }
  if (connectors.length === 0) return null;
  const lastPart = input.slice(previousEnd).trim();
  if (!lastPart) throw new UnsupportedMathError('Each side of a compound inequality must be nonempty.');
  parts.push(lastPart);
  return { parts, connectors };
}

function solveCompoundInequalities(
  parts: string[],
  connectors: ('and' | 'or')[],
  normalized: string,
  startTime: number
): SolutionResult {
  const results = parts.map((part) => solveInequality(part, normalizeMathExpression(part), startTime));
  const sets = results.map(intervalsFromResult);

  // AND binds more tightly than OR.
  const disjunctions: NumericInterval[][] = [];
  let current = sets[0];
  for (let index = 0; index < connectors.length; index += 1) {
    if (connectors[index] === 'and') {
      current = intersectIntervals(current, sets[index + 1]);
    } else {
      disjunctions.push(current);
      current = sets[index + 1];
    }
  }
  disjunctions.push(current);
  const combined = unionIntervals(disjunctions.flat());
  const variable = parts[0].match(/[a-zA-Z]/)?.[0] ?? 'x';
  const allExact = results.every((result) => result.exactAnswer !== undefined);
  const notation = combined.length ? combined.map(formatInterval).join(' ∪ ') : '∅';
  const answer = combined.length
    ? `${allExact ? '' : 'Approximate compound solution: '}${variable} ∈ ${notation}`
    : 'No solution: ∅';
  const latexNotation = combined.length ? combined.map(formatIntervalLatex).join(' \\cup ') : '\\emptyset';
  const residualNorm = Math.max(0, ...results.map((result) => result.verificationDetails.residualNorm));
  const roots = combined.flatMap((interval) => [interval.low, interval.high])
    .filter(Number.isFinite)
    .filter((value, index, values) => values.findIndex((candidate) => Math.abs(candidate - value) <= 1e-10) === index);

  return {
    success: true,
    problemType: 'Inequality',
    normalizedExpression: normalized,
    latexExpression: parts.map((part) => normalizeMathExpression(part)).join(' \\text{ and } '),
    finalAnswerLatex: combined.length
      ? `${variable} \\in ${latexNotation}`
      : '\\emptyset',
    finalAnswerPlain: answer,
    exactAnswer: allExact ? answer : undefined,
    roots,
    steps: [{
      stepNumber: 1,
      title: 'Combine inequality solution sets',
      description: 'Solve each inequality, then intersect for “and” and take the union for “or”.',
      mathExpression: `${parts.join(' ; ')} \\implies ${answer}`,
      rule: 'Compound Inequality Set Operations',
    }],
    isVerified: results.every((result) => result.isVerified),
    verificationDetails: {
      lhsValue: residualNorm,
      rhsValue: 0,
      residualNorm,
      status: allExact ? 'Exact Compound Inequality Verified' : 'Compound Inequality Verified with Approximate Boundaries',
    },
    executionTimeMs: elapsed(startTime),
  };
}

function intervalsFromResult(result: SolutionResult): NumericInterval[] {
  if (/no solution|∅/.test(result.finalAnswerPlain)) return [];
  if (/all real numbers/i.test(result.finalAnswerPlain)) {
    return [{ low: -Infinity, high: Infinity, includeLow: false, includeHigh: false, lowText: '-∞', highText: '∞' }];
  }
  const intervalText = result.finalAnswerPlain.match(/\(Interval:\s*(.*?)\s*\)$/i)?.[1]
    ?? result.finalAnswerPlain.match(/\b[a-zA-Z]\s*∈\s*(.*)$/u)?.[1];
  if (!intervalText) throw new UnsupportedMathError('Could not combine this inequality result as an interval set.');

  const intervals: NumericInterval[] = [];
  for (let index = 0; index < intervalText.length; index += 1) {
    const opening = intervalText[index];
    if (opening !== '(' && opening !== '[') continue;
    const comma = intervalText.indexOf(',', index + 1);
    if (comma < 0) break;
    const closingParen = intervalText.indexOf(')', comma + 1);
    const closingBracket = intervalText.indexOf(']', comma + 1);
    const closing = closingParen < 0 ? closingBracket
      : closingBracket < 0 ? closingParen
        : Math.min(closingParen, closingBracket);
    if (closing < 0) break;
    const lowText = intervalText.slice(index + 1, comma).trim();
    const highText = intervalText.slice(comma + 1, closing).trim();
    intervals.push({
      low: parseBound(lowText),
      high: parseBound(highText),
      includeLow: opening === '[',
      includeHigh: intervalText[closing] === ']',
      lowText,
      highText,
    });
    index = closing;
  }
  if (intervals.length === 0) throw new UnsupportedMathError('Could not read the inequality interval notation.');
  return unionIntervals(intervals);
}

function parseBound(text: string): number {
  const normalized = text.replace(/−/g, '-');
  if (normalized === '-∞' || normalized.toLowerCase() === '-inf') return -Infinity;
  if (normalized === '∞' || normalized.toLowerCase() === 'inf' || normalized === '+∞') return Infinity;
  const fraction = normalized.match(/^([+-]?\d+)\/(\d+)$/);
  if (fraction) {
    const denominator = Number(fraction[2]);
    if (denominator === 0) throw new UnsupportedMathError('An interval endpoint cannot divide by zero.');
    return Number(fraction[1]) / denominator;
  }
  const value = Number(normalized.replace(/^≈\s*/, ''));
  if (!Number.isFinite(value)) throw new UnsupportedMathError(`Cannot combine symbolic interval endpoint '${text}'.`);
  return value;
}

function solvePolynomialInequality(
  polynomial: Polynomial,
  variable: string,
  operator: string,
  normalized: string,
  startTime: number
): SolutionResult {
  const rationalCoefficients = polynomial.coefficients(variable);
  if (!rationalCoefficients || rationalCoefficients.some((coefficient) => !Number.isFinite(coefficient.toNumber()))) {
    throw new UnsupportedMathError('Polynomial coefficients are outside the numerical verification range.');
  }
  const coefficients = rationalCoefficients.map((coefficient) => coefficient.toNumber());
  if (rationalCoefficients.some((coefficient, index) => !coefficient.isZero() && coefficients[index] === 0)) {
    throw new UnsupportedMathError('Polynomial coefficients are outside the numerical verification range.');
  }
  const rootsResult = CASBridge.solvePolynomial(polynomial.toString(), variable, coefficients);
  if (!rootsResult.isComplete || rootsResult.roots.some((root) => !root.verified)) {
    throw new UnsupportedMathError('The polynomial inequality solver could not verify all critical points.');
  }

  const realRootCandidates = rootsResult.roots
    .filter((root) => root.decimal !== null)
    .map((root) => ({ value: root.decimal as number, text: root.text }))
    .sort((left, right) => left.value - right.value);
  const realRoots = realRootCandidates.filter((root, index, roots) => {
    if (index === 0 || root.value !== roots[index - 1].value) return true;
    if (root.text === roots[index - 1].text) return false;
    throw new UnsupportedMathError('Distinct critical points are too close to distinguish numerically.');
  });
  const hasExactRealLabels = rootsResult.method === 'symbolic' && realRoots.every((root) =>
    /^([+-]?\d+(?:\.\d+)?|[+-]?\d+\/\d+)$/.test(root.text)
  );
  const labels = new Map(realRoots.map((root) => [root.value, hasExactRealLabels ? root.text : formatApproximateNumber(root.value)]));
  const intervals: NumericInterval[] = [];

  for (let index = 0; index <= realRoots.length; index += 1) {
    const low = index === 0 ? -Infinity : realRoots[index - 1].value;
    const high = index === realRoots.length ? Infinity : realRoots[index].value;
    const sample = intervalSample(low, high);
    const value = evaluatePolynomial(coefficients, sample);
    if (!Number.isFinite(value)) throw new UnsupportedMathError('The polynomial sign could not be evaluated safely.');
    if (satisfiesSign(Math.sign(value), operator)) {
      intervals.push({
        low,
        high,
        includeLow: false,
        includeHigh: false,
        lowText: Number.isFinite(low) ? labels.get(low) ?? formatApproximateNumber(low) : '-∞',
        highText: Number.isFinite(high) ? labels.get(high) ?? formatApproximateNumber(high) : '∞',
      });
    }
  }

  if (operator === '<=' || operator === '>=') {
    for (const root of realRoots) {
      intervals.push({
        low: root.value,
        high: root.value,
        includeLow: true,
        includeHigh: true,
        lowText: labels.get(root.value) ?? formatApproximateNumber(root.value),
        highText: labels.get(root.value) ?? formatApproximateNumber(root.value),
      });
    }
  }

  const solutionIntervals = unionIntervals(intervals);
  const notation = solutionIntervals.length ? solutionIntervals.map(formatInterval).join(' ∪ ') : '∅';
  const exact = hasExactRealLabels;
  const answer = solutionIntervals.length
    ? `${exact ? '' : 'Approximate solution: '}${variable} ∈ ${notation}`
    : 'No solution: ∅';
  const latexNotation = solutionIntervals.length
    ? solutionIntervals.map(formatIntervalLatex).join(' \\cup ')
    : '\\emptyset';
  const residualNorm = Math.max(0, ...rootsResult.roots.map((root) => root.residualNorm ?? 0));
  const rootValues = realRoots.map((root) => root.value);

  return {
    success: true,
    problemType: 'Inequality',
    normalizedExpression: normalized,
    latexExpression: `${polynomial.toLatex()} ${operator} 0`,
    finalAnswerLatex: solutionIntervals.length ? `${variable} \\in ${latexNotation}` : '\\emptyset',
    finalAnswerPlain: answer,
    exactAnswer: exact ? answer : undefined,
    decimalAnswer: rootValues,
    roots: rootValues,
    steps: [
      {
        stepNumber: 1,
        title: 'Find critical points',
        description: 'Solve the boundary polynomial and retain real roots as interval endpoints.',
        mathExpression: `${polynomial.toLatex()} = 0 \\implies ${rootValues.map(formatApproximateNumber).join(', ') || 'no real roots'}`,
        rule: 'Polynomial Root Finding',
      },
      {
        stepNumber: 2,
        title: 'Test signs between critical points',
        description: 'Evaluate the polynomial once in each interval and include boundary roots only for a non-strict inequality.',
        mathExpression: `${variable} \\in ${latexNotation}`,
        rule: 'Polynomial Sign Chart',
      },
    ],
    isVerified: true,
    verificationDetails: {
      lhsValue: residualNorm,
      rhsValue: 0,
      residualNorm,
      status: exact
        ? 'Exact Polynomial Inequality Verified'
        : `Numerical critical points passed residual verification (${rootsResult.method}).`,
    },
    executionTimeMs: elapsed(startTime),
  };
}

function intervalSample(low: number, high: number): number {
  if (low === -Infinity && high === Infinity) return 0;
  if (low === -Infinity) return high - Math.max(1, Math.abs(high));
  if (high === Infinity) return low + Math.max(1, Math.abs(low));
  const midpoint = low + (high - low) / 2;
  if (midpoint <= low || midpoint >= high) {
    throw new UnsupportedMathError('Two critical points are too close to distinguish numerically.');
  }
  return midpoint;
}

function evaluatePolynomial(coefficients: number[], value: number): number {
  let result = 0;
  for (let index = coefficients.length - 1; index >= 0; index -= 1) {
    result = result * value + coefficients[index];
  }
  return result;
}

function satisfiesSign(sign: number, operator: string): boolean {
  if (operator === '<') return sign < 0;
  if (operator === '<=') return sign <= 0;
  if (operator === '>') return sign > 0;
  return sign >= 0;
}

function formatApproximateNumber(value: number): string {
  return Number(value.toPrecision(8)).toString();
}

function formatInterval(interval: NumericInterval): string {
  return `${interval.includeLow ? '[' : '('}${interval.lowText}, ${interval.highText}${interval.includeHigh ? ']' : ')'}`;
}

function formatIntervalLatex(interval: NumericInterval): string {
  const low = interval.lowText.replace(/∞/g, '\\infty');
  const high = interval.highText.replace(/∞/g, '\\infty');
  return `${interval.includeLow ? '[' : '('}${low}, ${high}${interval.includeHigh ? ']' : ')'}`;
}

function intersectIntervals(left: NumericInterval[], right: NumericInterval[]): NumericInterval[] {
  const intersections: NumericInterval[] = [];
  for (const first of left) {
    for (const second of right) {
      const low = first.low > second.low ? first.low : second.low;
      const high = first.high < second.high ? first.high : second.high;
      const includeLow = first.low > second.low ? first.includeLow
        : second.low > first.low ? second.includeLow
          : first.includeLow && second.includeLow;
      const includeHigh = first.high < second.high ? first.includeHigh
        : second.high < first.high ? second.includeHigh
          : first.includeHigh && second.includeHigh;
      if (low < high || (low === high && includeLow && includeHigh)) {
        intersections.push({
          low,
          high,
          includeLow,
          includeHigh,
          lowText: first.low === low ? first.lowText : second.lowText,
          highText: first.high === high ? first.highText : second.highText,
        });
      }
    }
  }
  return unionIntervals(intersections);
}

function unionIntervals(intervals: NumericInterval[]): NumericInterval[] {
  const sorted = [...intervals].sort((left, right) => left.low - right.low || Number(right.includeLow) - Number(left.includeLow));
  const merged: NumericInterval[] = [];
  for (const interval of sorted) {
    const previous = merged[merged.length - 1];
    if (!previous || interval.low > previous.high ||
      (interval.low === previous.high && !previous.includeHigh && !interval.includeLow)) {
      merged.push({ ...interval });
      continue;
    }
    if (interval.high > previous.high) {
      previous.high = interval.high;
      previous.highText = interval.highText;
      previous.includeHigh = interval.includeHigh;
    } else if (interval.high === previous.high) {
      previous.includeHigh ||= interval.includeHigh;
    }
  }
  return merged;
}
