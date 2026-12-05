import { ASTNode, SolutionResult } from '../types';

export const MAX_INPUT_LENGTH = 300;

export function stripBalancedOuterParens(s: string): string {
  let str = s.trim();
  while (str.startsWith('(') && str.endsWith(')')) {
    let depth = 0;
    let balanced = true;
    for (let i = 0; i < str.length - 1; i++) {
      if (str[i] === '(') depth++;
      else if (str[i] === ')') depth--;
      if (depth === 0) {
        balanced = false;
        break;
      }
    }
    if (balanced) {
      str = str.slice(1, -1).trim();
    } else {
      break;
    }
  }
  return str;
}

export function elapsed(startTime: number): number {
  return Number((performance.now() - startTime).toFixed(2));
}

export function failure(
  normalized: string,
  message: string,
  startTime: number,
  status = 'Error'
): SolutionResult {
  return {
    success: false,
    problemType: 'Unsupported',
    normalizedExpression: normalized,
    latexExpression: normalized,
    finalAnswerLatex: 'Unable to solve',
    finalAnswerPlain: 'Unable to solve',
    steps: [],
    isVerified: false,
    verificationDetails: { lhsValue: 0, rhsValue: 0, residualNorm: 0, status },
    executionTimeMs: elapsed(startTime),
    error: message,
  };
}

export function collectIdentifiers(node: ASTNode, result = new Set<string>()): Set<string> {
  if (node.type === 'Identifier') {
    result.add(node.name.toLowerCase());
    return result;
  }
  if (node.type === 'UnaryOp') {
    collectIdentifiers(node.argument, result);
    return result;
  }
  if (node.type === 'BinaryOp') {
    collectIdentifiers(node.left, result);
    collectIdentifiers(node.right, result);
    return result;
  }
  if (node.type === 'Equation') {
    collectIdentifiers(node.left, result);
    collectIdentifiers(node.right, result);
  }
  return result;
}

export function astToLatex(node: ASTNode): string {
  if (node.type === 'Number') {
    return node.raw;
  }
  if (node.type === 'Identifier') {
    return node.name;
  }
  if (node.type === 'UnaryOp') {
    const argLatex = astToLatex(node.argument);
    return node.operator === '-' ? `-${argLatex}` : argLatex;
  }
  if (node.type === 'PostfixOp') {
    const argLatex = astToLatex(node.argument);
    return `${argLatex}${node.operator}`;
  }
  if (node.type === 'FunctionCall') {
    const argLatex = astToLatex(node.argument);
    if (node.name === 'sqrt') {
      return `\\sqrt{${argLatex}}`;
    }
    if (node.name === 'abs') {
      return `\\left|${argLatex}\\right|`;
    }
    return `\\${node.name}\\left(${argLatex}\\right)`;
  }
  if (node.type === 'BinaryOp') {
    const leftLatex = astToLatex(node.left);
    const rightLatex = astToLatex(node.right);
    if (node.operator === '+') {
      return `${leftLatex} + ${rightLatex}`;
    }
    if (node.operator === '-') {
      return `${leftLatex} - ${rightLatex}`;
    }
    if (node.operator === '*') {
      // If multiplying coefficient and identifier/function/parens (e.g. 5 * x -> 5x), omit the \times
      if (
        (node.left.type === 'Number' && (node.right.type === 'Identifier' || node.right.type === 'FunctionCall' || node.right.type === 'BinaryOp')) ||
        (node.left.type === 'Identifier' && node.right.type === 'Identifier')
      ) {
        return `${leftLatex}${rightLatex}`;
      }
      return `${leftLatex} \\times ${rightLatex}`;
    }
    if (node.operator === '/') {
      return `\\frac{${leftLatex}}{${rightLatex}}`;
    }
    if (node.operator === '^') {
      const leftWrapped =
        node.left.type === 'BinaryOp' || node.left.type === 'UnaryOp'
          ? `(${leftLatex})`
          : leftLatex;
      return `${leftWrapped}^{${rightLatex}}`;
    }
  }
  if (node.type === 'Equation') {
    return `${astToLatex(node.left)} = ${astToLatex(node.right)}`;
  }
  return '';
}

export function absBig(n: bigint): bigint {
  return n < 0n ? -n : n;
}

export function gcdBig(a: bigint, b: bigint): bigint {
  let x = absBig(a);
  let y = absBig(b);
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

export function lcmBig(a: bigint, b: bigint): bigint {
  return (absBig(a) * absBig(b)) / gcdBig(a, b);
}

export function integerSqrtBig(n: bigint): bigint | null {
  if (n < 0n) return null;
  if (n < 2n) return n;
  let x0 = n;
  let x1 = (n + 1n) / 2n;
  while (x1 < x0) {
    x0 = x1;
    x1 = (x1 + n / x1) / 2n;
  }
  return x0 * x0 === n ? x0 : null;
}

export function simplifyRadicalBig(n: bigint): { outside: bigint; inside: bigint } {
  if (n <= 0n) return { outside: 1n, inside: 0n };
  let inside = n;
  let outside = 1n;
  for (let i = 2n; i * i <= inside; i++) {
    const sq = i * i;
    while (inside % sq === 0n) {
      outside *= i;
      inside /= sq;
    }
  }
  return { outside, inside };
}
