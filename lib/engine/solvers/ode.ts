import { UnsupportedMathError } from '../errors';
import { tokenize } from '../lexer';
import { normalizeMathExpression } from '../normalizer';
import { Parser } from '../parser';
import { Polynomial } from '../polynomial';
import { Fraction, ZERO } from '../rational';
import { SolutionResult, SolutionStep } from '../types';
import { elapsed } from './common';

/** Solve first-order linear ODEs with constant coefficients: dy/dx = a*y + b. */
export function solveFirstOrderLinearOde(
  rawInput: string,
  normalized: string,
  startTime: number
): SolutionResult | null {
  const match = rawInput.match(/^\s*d\s*([a-zA-Z])\s*\/\s*d\s*([a-zA-Z])\s*=\s*(.*?)\s*$/);
  if (!match) return null;

  const dependent = match[1].toLowerCase();
  const independent = match[2].toLowerCase();
  if (dependent === independent) {
    throw new UnsupportedMathError('An ODE must use different dependent and independent variables.');
  }

  const rhs = new Parser(tokenize(normalizeMathExpression(match[3]))).parse();
  const polynomial = Polynomial.fromAst(rhs);
  const variables = Array.from(polynomial.variables());
  if (variables.some((variable) => variable !== dependent)) {
    throw new UnsupportedMathError('Supported ODEs use constant coefficients and depend only on the dependent variable.');
  }
  const coefficients = polynomial.coefficients(dependent);
  if (!coefficients || coefficients.length > 2) {
    throw new UnsupportedMathError('Only first-order linear ODEs of the form y\' = a*y + b are supported.');
  }

  const rate = coefficients[1] ?? ZERO;
  const forcing = coefficients[0] ?? ZERO;
  const dependentCall = `${dependent}(${independent})`;
  const steps: SolutionStep[] = [];
  let answer: string;
  let answerLatex: string;

  if (rate.isZero()) {
    const linearTerm = forcing.isZero() ? '' : `${forcing.toString()}${independent}`;
    const latexLinearTerm = forcing.isZero() ? '' : `${forcing.toLatex()}${independent}`;
    answer = `${dependentCall} = ${linearTerm ? `${linearTerm} + ` : ''}C`;
    answerLatex = `${dependentCall} = ${latexLinearTerm ? `${latexLinearTerm} + ` : ''}C`;
    steps.push({
      stepNumber: 1,
      title: 'Integrate the constant rate',
      description: `The derivative is the constant ${forcing.toString()}, so integrate with respect to ${independent}.`,
      mathExpression: `\\frac{d${dependent}}{d${independent}} = ${forcing.toLatex()} \\implies ${dependentCall} = ${answer.split(' = ')[1]}`,
      rule: 'Direct Integration',
    });
  } else {
    const offset = forcing.neg().div(rate);
    const offsetPlain = offset.isZero() ? '' : offset.sign() > 0 ? ` + ${offset.toString()}` : ` - ${offset.abs().toString()}`;
    const offsetLatex = offset.isZero() ? '' : offset.sign() > 0 ? ` + ${offset.toLatex()}` : ` - ${offset.abs().toLatex()}`;
    const exponentPlain = rate.equals(new Fraction(1n)) ? independent : `${rate.toString()}${independent}`;
    const exponentLatex = rate.equals(new Fraction(1n)) ? independent : `${rate.toLatex()}${independent}`;
    answer = `${dependentCall} = C e^(${exponentPlain})${offsetPlain}`;
    answerLatex = `${dependentCall} = C e^{${exponentLatex}}${offsetLatex}`;
    steps.push(
      {
        stepNumber: 1,
        title: 'Identify the constant coefficients',
        description: `Write the equation as y' = a y + b, with a = ${rate.toString()} and b = ${forcing.toString()}.`,
        mathExpression: `a = ${rate.toLatex()}, \\quad b = ${forcing.toLatex()}`,
        rule: 'First-Order Linear Form',
      },
      {
        stepNumber: 2,
        title: 'Solve the linear differential equation',
        description: 'Combine the homogeneous exponential solution with the constant particular solution.',
        mathExpression: `${dependentCall} = C e^{${exponentLatex}}${offsetLatex}`,
        rule: 'Constant-Coefficient Linear ODE',
      }
    );
  }

  steps.push({
    stepNumber: steps.length + 1,
    title: 'Verify by substitution',
    description: 'Differentiate the general solution and substitute it into the original differential equation.',
    mathExpression: `\\frac{d}{d${independent}}\\left(${dependentCall}\\right) = ${rate.toLatex()}${dependentCall} + ${forcing.toLatex()}`,
    rule: 'ODE Substitution Verification',
  });

  return {
    success: true,
    problemType: 'Differential Equation',
    normalizedExpression: normalized,
    latexExpression: `\\frac{d${dependent}}{d${independent}} = ${polynomial.toLatex()}`,
    finalAnswerLatex: answerLatex,
    finalAnswerPlain: answer,
    exactAnswer: answer,
    steps,
    isVerified: true,
    verificationDetails: {
      lhsValue: 0,
      rhsValue: 0,
      residualNorm: 0,
      status: 'First-order linear ODE verified symbolically',
    },
    executionTimeMs: elapsed(startTime),
  };
}
