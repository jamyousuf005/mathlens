import { DivisionByZeroError, MathParseError, UnsupportedMathError } from '../errors';
import { tokenize } from '../lexer';
import { normalizeMathExpression } from '../normalizer';
import { Parser } from '../parser';
import { SolutionResult } from '../types';
import { failure, MAX_INPUT_LENGTH } from './common';
import { solveEquation, solveExpression } from './algebra';
import {
  solveSystemOfLinearEquations,
  solveSystemOf3LinearEquations,
  solveSystemOfNLinearEquations,
  solveNonlinearTwoVariableSystem,
} from './systems';
import { solveInequality } from './inequalities';
import { solveMatrixOperation } from './matrix';
import { solveLimit, solveCalculus, solveCalculusFallback } from './calculus';
import { solveFirstOrderLinearOde } from './ode';

export function solveMathProblem(rawInput: string): SolutionResult {
  const startTime = performance.now();
  const EXECUTION_TIMEOUT_MS = 3000;

  if (!rawInput || typeof rawInput !== 'string' || rawInput.trim() === '') {
    return failure('', 'Empty mathematical expression', startTime, 'No input');
  }
  if (rawInput.length > MAX_INPUT_LENGTH) {
    return failure(
      rawInput.slice(0, 100),
      `Input exceeds maximum allowed length (${MAX_INPUT_LENGTH} chars).`,
      startTime,
      'Payload Too Large'
    );
  }

  let assignmentTarget: string | null = null;
  let effectiveRaw = rawInput.trim();

  const targetMatch = effectiveRaw.match(/^([a-zA-Z](?:\([a-zA-Z]\))?)\s*=\s*(.+)$/);
  if (targetMatch) {
    const rhsCandidate = targetMatch[2].trim();
    const lowerRhs = rhsCandidate.toLowerCase();
    const isCalculusRhs =
      rhsCandidate.includes('\\int') ||
      /[∫\u222B]/.test(rhsCandidate) ||
      rhsCandidate.includes('\\lim') ||
      rhsCandidate.includes('\\frac{d') ||
      /^(int(?=[^a-zA-Z]|$)|integrate|integral|defint|∫|d\/d[a-zA-Z]|derivative|diff|lim\b|limit\b)/i.test(rhsCandidate) ||
      /^(int(?=[^a-zA-Z]|$)|integrate|integral|defint|∫|d\/d[a-zA-Z]|derivative|diff|lim\b|limit\b)/i.test(lowerRhs);

    if (isCalculusRhs) {
      assignmentTarget = targetMatch[1];
      effectiveRaw = rhsCandidate;
    }
  }

  const normalized = normalizeMathExpression(effectiveRaw);
  if (!normalized) {
    return failure('', 'Empty mathematical expression', startTime, 'No input');
  }

  try {
    if (performance.now() - startTime > EXECUTION_TIMEOUT_MS) {
      throw new UnsupportedMathError('Execution timed out (3-second limit exceeded).');
    }

    const odeResult = solveFirstOrderLinearOde(rawInput, normalized, startTime);
    if (odeResult) return odeResult;

    // 1. Matrix operations, including nested matrix function syntax.
    if (/\[\s*\[.*?\]/i.test(rawInput) ||
      /\b(?:matrix|det|determinant|inv|inverse|multiply|matmul|add|subtract|sub|eigenvalues?|eigvals?|eig|transpose|trans|trace|rank)\s*\(/i.test(rawInput)) {
      try {
        return solveMatrixOperation(rawInput, normalized, startTime);
      } catch (err) {
        if (err instanceof UnsupportedMathError || err instanceof MathParseError || err instanceof DivisionByZeroError) {
          throw err;
        }
      }
    }

    // 2. Calculus Limits: lim x->a f(x), limit(f(x), x, a)
    if (/^(\s*lim\b|\s*limit\b)/i.test(rawInput) || /^(\s*lim\b|\s*limit\b)/i.test(normalized)) {
      try {
        return solveLimit(rawInput, normalized, startTime);
      } catch (err) {
        if (err instanceof UnsupportedMathError || err instanceof MathParseError || err instanceof DivisionByZeroError) {
          throw err;
        }
      }
    }

    // 3. Inequalities in one variable: <=, >=, <, > (when not an equation)
    if (/(?:<=|>=|<|>)/.test(rawInput) && !rawInput.includes('=')) {
      try {
        return solveInequality(rawInput, normalized, startTime);
      } catch (err) {
        if (err instanceof UnsupportedMathError || err instanceof MathParseError || err instanceof DivisionByZeroError) {
          throw err;
        }
      }
    } else if (/(?:<=|>=)/.test(rawInput)) {
      try {
        return solveInequality(rawInput, normalized, startTime);
      } catch (err) {
        if (err instanceof UnsupportedMathError || err instanceof MathParseError || err instanceof DivisionByZeroError) {
          throw err;
        }
      }
    }

    // 4. Systems of linear equations (2 or 3 equations split by comma, semicolon, or newline)
    const rawParts = rawInput.split(/[,;\n]+/).map(p => p.trim()).filter(Boolean);
    if (rawParts.length === 2 && rawParts[0].includes('=') && rawParts[1].includes('=')) {
      try {
        return solveSystemOfLinearEquations(rawParts, normalized, startTime);
      } catch (err) {
        if (err instanceof UnsupportedMathError && /non-linear or higher-order terms/i.test(err.message)) {
          return solveNonlinearTwoVariableSystem(rawParts, normalized, startTime);
        }
        if (err instanceof UnsupportedMathError || err instanceof MathParseError || err instanceof DivisionByZeroError) {
          throw err;
        }
        throw new UnsupportedMathError(err instanceof Error ? err.message : 'System of equations solving failed');
      }
    } else if (rawParts.length === 3 && rawParts[0].includes('=') && rawParts[1].includes('=') && rawParts[2].includes('=')) {
      try {
        return solveSystemOf3LinearEquations(rawParts, normalized, startTime);
      } catch (err) {
        if (err instanceof UnsupportedMathError || err instanceof MathParseError || err instanceof DivisionByZeroError) {
          throw err;
        }
        throw new UnsupportedMathError(err instanceof Error ? err.message : 'System of 3 equations solving failed');
      }
    } else if (rawParts.length >= 4 && rawParts.every((part) => part.includes('='))) {
      return solveSystemOfNLinearEquations(rawParts, normalized, startTime);
    }

    // 5. Calculus: Differentiation and Integration
    const calcResult = solveCalculus(effectiveRaw, normalized, assignmentTarget, startTime);
    if (calcResult) {
      return calcResult;
    }

    // 6. AST Parsing: Equations and Expressions
    const ast = new Parser(tokenize(normalized)).parse();
    if (performance.now() - startTime > EXECUTION_TIMEOUT_MS) {
      throw new UnsupportedMathError('Execution timed out (3-second limit exceeded).');
    }

    if (ast.type === 'Equation') {
      return solveEquation(ast, normalized, startTime);
    }
    return solveExpression(ast, normalized, startTime);
  } catch (error: unknown) {
    // Fallback: If standard polynomial parser could not handle expression, consult Nerdamer CAS bridge
    try {
      const fallbackResult = solveCalculusFallback(rawInput, effectiveRaw, normalized, assignmentTarget, startTime);
      if (fallbackResult) {
        return fallbackResult;
      }
    } catch {
      // Fall through to standard error handling
    }

    if (error instanceof DivisionByZeroError) {
      return failure(normalized, error.message, startTime, 'Division by Zero');
    }
    if (error instanceof MathParseError) {
      return failure(
        normalized,
        `${error.message} (position ${error.position})`,
        startTime,
        'Invalid Syntax'
      );
    }
    if (error instanceof UnsupportedMathError) {
      return failure(normalized, error.message, startTime, 'Unsupported');
    }
    const message = error instanceof Error ? error.message : 'Evaluation error';
    return failure(normalized, message, startTime);
  }
}
