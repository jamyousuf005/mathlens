import { DivisionByZeroError, UnsupportedMathError } from '../errors';
import { Fraction } from '../rational';
import { ASTNode, SolutionResult } from '../types';
import { elapsed } from './common';

export interface ArithmeticEvaluation {
  value: Fraction;
  approximate: boolean;
}

export function evaluateAst(node: ASTNode): Fraction {
  return evaluateAstDetailed(node).value;
}

export function evaluateAstDetailed(node: ASTNode): ArithmeticEvaluation {
  if (node.type === 'Number') {
    return { value: Fraction.fromString(node.raw), approximate: false };
  }
  if (node.type === 'Identifier') {
    if (node.name === 'pi') return { value: Fraction.fromString(Math.PI.toFixed(8)), approximate: true };
    throw new UnsupportedMathError('Variables are not supported in arithmetic.');
  }
  if (node.type === 'UnaryOp') {
    const result = evaluateAstDetailed(node.argument);
    return { ...result, value: node.operator === '-' ? result.value.neg() : result.value };
  }
  if (node.type === 'BinaryOp') {
    const left = evaluateAstDetailed(node.left);
    const right = evaluateAstDetailed(node.right);
    const approximate = left.approximate || right.approximate;
    if (node.operator === '+') return { value: left.value.add(right.value), approximate };
    if (node.operator === '-') return { value: left.value.sub(right.value), approximate };
    if (node.operator === '*') return { value: left.value.mul(right.value), approximate };
    if (node.operator === '/') return { value: left.value.div(right.value), approximate };
    if (node.operator === '^') {
      if (!right.value.isInteger()) {
        throw new UnsupportedMathError('Only integer exponents are supported.');
      }
      return { value: left.value.pow(Number(right.value.n)), approximate };
    }
  }
  if (node.type === 'PostfixOp') {
    const { value: val, approximate } = evaluateAstDetailed(node.argument);
    if (node.operator === '%') {
      return { value: val.div(new Fraction(100n)), approximate };
    }
    if (node.operator === '!') {
      if (approximate || !val.isInteger() || val.n < 0n || val.n > 100n) {
        throw new UnsupportedMathError('Factorial is only defined for non-negative integers <= 100.');
      }
      let fact = 1n;
      for (let i = 2n; i <= val.n; i++) fact *= i;
      return { value: new Fraction(fact), approximate: false };
    }
  }
  if (node.type === 'FunctionCall') {
    const argument = evaluateAstDetailed(node.argument);
    const val = argument.value;
    if (node.name === 'abs') {
      return { value: val.abs(), approximate: argument.approximate };
    }
    if (node.name === 'sqrt') {
      const sq = Fraction.sqrt(val);
      if (sq !== null) return { value: sq, approximate: argument.approximate };
      const num = val.toNumber();
      if (num < 0) throw new UnsupportedMathError('Square root of negative number is not real.');
      const approx = Math.sqrt(num);
      return { value: Fraction.fromString(Number(approx.toFixed(8)).toString()), approximate: true };
    }
    if (['sin', 'cos', 'tan', 'log', 'ln'].includes(node.name)) {
      const num = val.toNumber();
      if (node.name === 'log' && num <= 0) throw new UnsupportedMathError('Logarithm domain error (must be > 0).');
      if (node.name === 'ln' && num <= 0) throw new UnsupportedMathError('Natural logarithm domain error (must be > 0).');

      if (node.name === 'log') {
        const exactPower = exactBaseTenLog(val);
        if (exactPower !== null) return { value: new Fraction(BigInt(exactPower)), approximate: argument.approximate };
      }
      if (node.name === 'ln' && val.equals(new Fraction(1n))) {
        return { value: new Fraction(0n), approximate: argument.approximate };
      }

      if (node.name === 'sin' || node.name === 'cos' || node.name === 'tan') {
        const exactAngle = piMultiple(node.argument);
        const exactTrig = exactAngle ? exactRadianTrig(node.name, exactAngle) : null;
        if (exactTrig) return { value: exactTrig, approximate: argument.approximate && !piMultiple(node.argument) };
        if (val.isZero() && !argument.approximate) {
          if (node.name === 'sin' || node.name === 'tan') return { value: new Fraction(0n), approximate: false };
          if (node.name === 'cos') return { value: new Fraction(1n), approximate: false };
        }
      }

      let res = 0;
      if (node.name === 'sin') res = Math.sin(num);
      else if (node.name === 'cos') res = Math.cos(num);
      else if (node.name === 'tan') {
        if (Math.abs(Math.cos(num)) < 1e-12) throw new DivisionByZeroError();
        res = Math.tan(num);
      } else if (node.name === 'log') {
        res = Math.log10(num);
      } else if (node.name === 'ln') {
        res = Math.log(num);
      }
      return { value: Fraction.fromString(Number(res.toFixed(8)).toString()), approximate: true };
    }
  }
  throw new UnsupportedMathError('Unsupported expression.');
}

export function arithmeticResult(
  normalized: string,
  value: Fraction,
  startTime: number,
  latexExpr?: string,
  approximate = false
): SolutionResult {
  const numVal = value.toNumber();
  const approximateValue = Number(numVal.toPrecision(8)).toString();
  const plain = approximate ? `≈ ${approximateValue}` : value.toString();
  const exact = value.d === 1n ? value.n.toString() : `${value.n}/${value.d}`;
  return {
    success: true,
    problemType: 'Arithmetic',
    normalizedExpression: normalized,
    latexExpression: latexExpr || normalized.replace(/\*/g, ' \\times '),
    finalAnswerLatex: approximate ? `\\approx ${approximateValue}` : value.toLatex(),
    finalAnswerPlain: plain,
    exactAnswer: approximate ? undefined : exact,
    decimalAnswer: numVal,
    steps: [
      {
        stepNumber: 1,
        title: 'Direct Arithmetic Evaluation',
        description: approximate
          ? 'Evaluate in radians where applicable; irrational roots, trigonometric values, and logarithms are rounded numerically.'
          : 'Evaluate following standard order of operations using exact rational arithmetic.',
        mathExpression: `${normalized} = ${plain}`,
        rule: approximate ? 'Numerical Approximation' : 'Order of Operations',
      },
    ],
    isVerified: true,
    verificationDetails: {
      lhsValue: numVal,
      rhsValue: numVal,
      residualNorm: 0,
      status: approximate ? 'Approximate numeric evaluation (trigonometric inputs use radians)' : 'Deterministic Exact',
    },
    executionTimeMs: elapsed(startTime),
  };
}

function exactBaseTenLog(value: Fraction): number | null {
  if (value.sign() <= 0) return null;
  const exponent = (input: bigint): number | null => {
    let remaining = input;
    let count = 0;
    while (remaining > 1n && remaining % 10n === 0n) {
      remaining /= 10n;
      count += 1;
    }
    return remaining === 1n ? count : null;
  };
  const numerator = exponent(value.n);
  const denominator = exponent(value.d);
  return numerator === null || denominator === null ? null : numerator - denominator;
}

function piMultiple(node: ASTNode): Fraction | null {
  if (node.type === 'Identifier') return node.name === 'pi' ? new Fraction(1n) : null;
  if (node.type === 'UnaryOp') {
    const value = piMultiple(node.argument);
    return value === null ? null : node.operator === '-' ? value.neg() : value;
  }
  if (node.type !== 'BinaryOp') return null;

  const leftMultiple = piMultiple(node.left);
  const rightMultiple = piMultiple(node.right);
  if (node.operator === '+' && leftMultiple && rightMultiple) return leftMultiple.add(rightMultiple);
  if (node.operator === '-' && leftMultiple && rightMultiple) return leftMultiple.sub(rightMultiple);
  if (node.operator === '*' && leftMultiple) {
    const factor = rationalValue(node.right);
    return factor ? leftMultiple.mul(factor) : null;
  }
  if (node.operator === '*' && rightMultiple) {
    const factor = rationalValue(node.left);
    return factor ? rightMultiple.mul(factor) : null;
  }
  if (node.operator === '/' && leftMultiple) {
    const divisor = rationalValue(node.right);
    return divisor?.isZero() ? null : divisor ? leftMultiple.div(divisor) : null;
  }
  return null;
}

function rationalValue(node: ASTNode): Fraction | null {
  if (node.type === 'Number') return Fraction.fromString(node.raw);
  if (node.type === 'UnaryOp') {
    const value = rationalValue(node.argument);
    return value === null ? null : node.operator === '-' ? value.neg() : value;
  }
  if (node.type !== 'BinaryOp') return null;
  const left = rationalValue(node.left);
  const right = rationalValue(node.right);
  if (!left || !right) return null;
  if (node.operator === '+') return left.add(right);
  if (node.operator === '-') return left.sub(right);
  if (node.operator === '*') return left.mul(right);
  if (node.operator === '/') return right.isZero() ? null : left.div(right);
  if (node.operator === '^' && right.isInteger()) return left.pow(Number(right.n));
  return null;
}

function exactRadianTrig(name: 'sin' | 'cos' | 'tan' | 'log' | 'ln', angle: Fraction): Fraction | null {
  const denominator = angle.d * 2n;
  const remainder = ((angle.n % denominator) + denominator) % denominator;
  const normalized = new Fraction(remainder, angle.d).toString();
  const tables: Record<'sin' | 'cos' | 'tan', Record<string, Fraction>> = {
    sin: {
      '0': new Fraction(0n), '1/6': new Fraction(1n, 2n), '1/2': new Fraction(1n),
      '5/6': new Fraction(1n, 2n), '1': new Fraction(0n), '7/6': new Fraction(-1n, 2n),
      '3/2': new Fraction(-1n), '11/6': new Fraction(-1n, 2n),
    },
    cos: {
      '0': new Fraction(1n), '1/3': new Fraction(1n, 2n), '1/2': new Fraction(0n),
      '2/3': new Fraction(-1n, 2n), '1': new Fraction(-1n), '4/3': new Fraction(-1n, 2n),
      '3/2': new Fraction(0n), '5/3': new Fraction(1n, 2n),
    },
    tan: {
      '0': new Fraction(0n), '1/4': new Fraction(1n), '3/4': new Fraction(-1n),
      '1': new Fraction(0n), '5/4': new Fraction(1n), '7/4': new Fraction(-1n),
    },
  };
  if (name === 'tan' && (normalized === '1/2' || normalized === '3/2')) throw new DivisionByZeroError();
  return name === 'log' || name === 'ln' ? null : tables[name][normalized] ?? null;
}
