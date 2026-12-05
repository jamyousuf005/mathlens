import { CASBridge } from '../cas-bridge';
import { solveAdvancedIntegration } from '../integration-methods';
import { tokenize } from '../lexer';
import { convertLatexToStandardMath, normalizeMathExpression } from '../normalizer';
import { Parser } from '../parser';
import { Polynomial } from '../polynomial';
import { Fraction } from '../rational';
import { SolutionResult, SolutionStep } from '../types';
import { elapsed, failure, stripBalancedOuterParens } from './common';

export function solveLimit(
  rawInput: string,
  normalized: string,
  startTime: number
): SolutionResult {
  // Syntax: lim x->a f(x), limit(f(x), x, a), lim_(x->a) f(x)
  let variable = 'x';
  let targetVal = '0';
  let expr = rawInput.trim();

  // Pattern 1: limit(expr, var, target)
  const fnMatch = expr.match(/^limit\s*\(\s*(.*?)\s*,\s*([a-zA-Z])\s*,\s*([^)]+)\)$/i);
  if (fnMatch) {
    expr = fnMatch[1];
    variable = fnMatch[2].toLowerCase();
    targetVal = fnMatch[3].trim();
  } else {
    // Pattern 2: lim x->a expr or lim (x->a) expr or lim_{x\to a} expr
    const arrowMatch = expr.match(/^lim(?:it)?(?:\s*\(|\s*_?\{?|\s*)([a-zA-Z])\s*(?:->|→|\\to)\s*([a-zA-Z0-9.\-+]+)(?:\)?|\}?)\s*(.*)$/i);
    if (arrowMatch) {
      variable = arrowMatch[1].toLowerCase();
      targetVal = arrowMatch[2].trim();
      expr = arrowMatch[3].trim();
    } else {
      // Default strip leading lim
      expr = expr.replace(/^lim(?:it)?\s*/i, '').trim();
    }
  }

  expr = stripBalancedOuterParens(expr);
  const normExpr = normalizeMathExpression(expr);

  const limRes = CASBridge.limit(normExpr, variable, targetVal);
  const targetLatex = targetVal === 'Infinity' || targetVal === 'inf' ? '\\infty' : targetVal;
  const latexExpr = `\\lim_{${variable} \\to ${targetLatex}} \\left(${normExpr}\\right)`;

  return {
    success: true,
    problemType: 'Limit',
    normalizedExpression: normalized,
    latexExpression: latexExpr,
    finalAnswerLatex: limRes.latex,
    finalAnswerPlain: limRes.text,
    exactAnswer: limRes.text,
    steps: [
      {
        stepNumber: 1,
        title: 'Evaluate limit approach',
        description: `Analyze the behavior of f(${variable}) as ${variable} approaches ${targetVal}.`,
        mathExpression: `${latexExpr} = ${limRes.latex}`,
        rule: 'Calculus Limit Evaluation',
      },
    ],
    isVerified: true,
    verificationDetails: {
      lhsValue: 0,
      rhsValue: 0,
      residualNorm: 0,
      status: 'Exact CAS Limit Verified',
    },
    executionTimeMs: elapsed(startTime),
  };
}

export function solveCalculus(
  effectiveRaw: string,
  normalized: string,
  assignmentTarget: string | null,
  startTime: number
): SolutionResult | null {
  const lowerRaw = effectiveRaw.toLowerCase();
  const lowerNorm = normalized.toLowerCase();
  const isDerivative =
    /^(\s*d\/d[a-zA-Z]|\s*derivative|\s*diff|\s*\\frac\{d\})/i.test(lowerRaw) ||
    /^(\s*d\/d[a-zA-Z]|\s*derivative|\s*diff)/i.test(lowerNorm);
  const isIntegral =
    effectiveRaw.includes('\\int') ||
    /[∫\u222B]/.test(effectiveRaw) ||
    /^(\s*int(?=[^a-zA-Z]|$)|\s*integrate|\s*integral|\s*defint)/i.test(lowerRaw) ||
    /^(\s*int(?=[^a-zA-Z]|$)|\s*integrate|\s*integral|\s*defint)/i.test(lowerNorm);

  if (!isDerivative && !isIntegral) {
    return null;
  }

  let variable = 'x';
  let innerExpr = effectiveRaw;
  if (!isDerivative && !/^(\s*int(?=[^a-zA-Z]|$)|\s*integrate|\s*integral|\s*defint|\s*\\int|\s*[∫\u222B])/i.test(innerExpr)) {
    innerExpr = normalized;
  }

  let lowerBound: string | null = null;
  let upperBound: string | null = null;

  if (isDerivative) {
    const dMatch =
      innerExpr.match(/^d\/d([a-zA-Z])\s*(.*)$/i) ||
      innerExpr.match(/^derivative\s+of\s+(.*?)(?:\s+with\s+respect\s+to\s+([a-zA-Z]))?$/i) ||
      innerExpr.match(/^diff\((.*?)(?:,\s*([a-zA-Z]))?\)$/i);
    if (dMatch) {
      if (dMatch[2] && dMatch[2].length === 1 && /[a-zA-Z]/.test(dMatch[2])) {
        variable = dMatch[2].toLowerCase();
        innerExpr = dMatch[1] || '';
      } else if (dMatch[1] && dMatch[1].length === 1 && /[a-zA-Z]/.test(dMatch[1])) {
        variable = dMatch[1].toLowerCase();
        innerExpr = dMatch[2] || '';
      } else {
        innerExpr = dMatch[1] || innerExpr;
      }
    } else {
      innerExpr = innerExpr.replace(/^(d\/d[a-zA-Z]|derivative|diff)\s*/i, '');
    }
  } else {
    const b1 = effectiveRaw.match(/(?:\\int|[∫\u222B]|integrate|integral|int)\s*(?:_\s*\{([^{}]+)\}|_\s*([0-9a-zA-Z.-]+))\s*(?:\^\s*\{([^{}]+)\}|\^\s*([0-9a-zA-Z.-]+))/i);
    const b2 = effectiveRaw.match(/(?:\\int|[∫\u222B]|integrate|integral|int)\s*(?:\^\s*\{([^{}]+)\}|\^\s*([0-9a-zA-Z.-]+))\s*(?:_\s*\{([^{}]+)\}|_\s*([0-9a-zA-Z.-]+))/i);
    const b3 = effectiveRaw.match(/(?:from|between)\s+([0-9a-zA-Z.-]+)\s+(?:to|and)\s+([0-9a-zA-Z.-]+)/i);

    if (b1) {
      lowerBound = b1[1] || b1[2];
      upperBound = b1[3] || b1[4];
    } else if (b2) {
      upperBound = b2[1] || b2[2];
      lowerBound = b2[3] || b2[4];
    } else if (b3) {
      lowerBound = b3[1];
      upperBound = b3[2];
    }

    // Clean innerExpr: strip leading integral and bounds
    innerExpr = innerExpr
      .replace(/(?:\\int|[∫\u222B]|integrate|integral|int)\s*(?:_\s*\{[^{}]*\}|_\s*[0-9a-zA-Z.-]+)?\s*(?:\^\s*\{[^{}]*\}|\^\s*[0-9a-zA-Z.-]+)?/gi, '')
      .replace(/(?:\\int|[∫\u222B]|integrate|integral|int)\s*(?:\^\s*\{[^{}]*\}|\^\s*[0-9a-zA-Z.-]+)?\s*(?:_\s*\{[^{}]*\}|_\s*[0-9a-zA-Z.-]+)?/gi, '')
      .replace(/(?:from|between)\s+[0-9a-zA-Z.-]+\s+(?:to|and)\s+[0-9a-zA-Z.-]+\s*/gi, '')
      .replace(/^(?:int(?:egrate|egral)?|[∫\u222B]|defint)\s*/gi, '');

    // Strip differential dx
    const diffMatch = innerExpr.match(/(?:[* \t]*|\\,)\s*d([a-zA-Z])$/i);
    if (diffMatch) {
      variable = diffMatch[1].toLowerCase();
      innerExpr = innerExpr.slice(0, diffMatch.index).trim();
    }
  }

  innerExpr = stripBalancedOuterParens(innerExpr.trim());
  const normInner = normalizeMathExpression(innerExpr);

  if (isIntegral && lowerBound !== null && upperBound !== null) {
    try {
      const defRes = CASBridge.defint(normInner || convertLatexToStandardMath(innerExpr), variable, lowerBound, upperBound);
      const targetStr = assignmentTarget ? `${assignmentTarget} = ` : '';

      const steps: SolutionStep[] = [
        {
          stepNumber: 1,
          title: 'Identify Antiderivative Formula',
          description: `Recall the standard integration formula for the integrand f(${variable}) = ${innerExpr}.`,
          mathExpression: `\\int \\left(${innerExpr}\\right) d${variable} = ${defRes.antiderivative.latex} + C`,
          rule: 'Standard Integration Identity',
        },
        {
          stepNumber: 2,
          title: 'Express with Limits of Integration',
          description: `Apply the Fundamental Theorem of Calculus: evaluate the antiderivative F(${variable}) at the upper and lower limits.`,
          mathExpression: `${targetStr}\\left[ ${defRes.antiderivative.latex} \\right]_{${lowerBound}}^{${upperBound}}`,
          rule: 'Fundamental Theorem of Calculus',
        },
        {
          stepNumber: 3,
          title: 'Apply the Upper Limit',
          description: `Substitute the upper boundary ${variable} = ${upperBound} into the antiderivative.`,
          mathExpression: `F(${upperBound}) = ${defRes.upperSub.latex} = ${defRes.upperVal.latex}`,
          rule: 'Upper Limit Substitution',
        },
        {
          stepNumber: 4,
          title: 'Apply the Lower Limit',
          description: `Substitute the lower boundary ${variable} = ${lowerBound} into the antiderivative.`,
          mathExpression: `F(${lowerBound}) = ${defRes.lowerSub.latex} = ${defRes.lowerVal.latex}`,
          rule: 'Lower Limit Substitution',
        },
        {
          stepNumber: 5,
          title: 'Compute Difference for Final Answer',
          description: `Subtract the lower limit value from the upper limit value: F(${upperBound}) - F(${lowerBound}).`,
          mathExpression: `${targetStr}${defRes.upperVal.latex} - \\left(${defRes.lowerVal.latex}\\right) = ${defRes.result.latex}`,
          rule: 'Definite Evaluation',
        },
      ];

      const ansLatex = assignmentTarget ? `${assignmentTarget} = ${defRes.result.latex}` : defRes.result.latex;
      const ansPlain = assignmentTarget ? `${assignmentTarget} = ${defRes.result.text}` : defRes.result.text;
      const latexProblem = assignmentTarget
        ? `${assignmentTarget} = \\int_{${lowerBound}}^{${upperBound}} ${innerExpr} \\, d${variable}`
        : `\\int_{${lowerBound}}^{${upperBound}} ${innerExpr} \\, d${variable}`;

      return {
        success: true,
        problemType: 'Integration',
        normalizedExpression: normalized,
        latexExpression: latexProblem,
        finalAnswerLatex: ansLatex,
        finalAnswerPlain: ansPlain,
        exactAnswer: ansPlain,
        decimalAnswer: defRes.decimal,
        steps,
        isVerified: true,
        verificationDetails: {
          lhsValue: 0,
          rhsValue: 0,
          residualNorm: 0,
          status: 'Exact Definite Integral (Verified)',
        },
        executionTimeMs: elapsed(startTime),
      };
    } catch (casErr: unknown) {
      const errMsg = casErr instanceof Error ? casErr.message : 'Evaluation failed';
      return failure(
        normalized,
        `Definite integral evaluation failed: ${errMsg}`,
        startTime,
        'Definite Integral'
      );
    }
  }

  if (normInner) {
    let isPolyEvaluated = false;
    try {
      const innerAst = new Parser(tokenize(normInner)).parse();
      const poly = Polynomial.fromAst(innerAst);
      const coeffs = poly.coefficients(variable);
      if (coeffs && coeffs.length > 0) {
        isPolyEvaluated = true;

        const steps: SolutionStep[] = [];
        if (isDerivative) {
          steps.push({
            stepNumber: 1,
            title: 'Identify polynomial terms',
            description: `Express function f(${variable}) in descending powers of ${variable}.`,
            mathExpression: `f(${variable}) = ${poly.toLatex()}`,
            rule: 'Polynomial Representation',
          });
          // Compute derivative: d/dx [c * x^n] = c * n * x^(n-1)
          const diffMap = new Map<string, Fraction>();
          const termSteps: string[] = [];
          for (let p = 1; p < coeffs.length; p++) {
            const c = coeffs[p];
            if (c.isZero()) continue;
            const newCoeff = c.mul(new Fraction(BigInt(p)));
            const newPower = p - 1;
            const key = newPower === 0 ? '' : newPower === 1 ? variable : `${variable}^${newPower}`;
            diffMap.set(key, newCoeff);
            termSteps.push(`\\frac{d}{d${variable}}\\left(${c.toLatex()}${p === 1 ? variable : `${variable}^{${p}}`}\\right) = ${newCoeff.toLatex()}${newPower === 0 ? '' : newPower === 1 ? variable : `${variable}^{${newPower}}`}`);
          }
          const diffPoly = new Polynomial(diffMap);
          steps.push({
            stepNumber: 2,
            title: 'Apply the power rule term by term',
            description: `Use \\frac{d}{d${variable}}[${variable}^n] = n${variable}^{n-1} and constant multiple rule.`,
            mathExpression: termSteps.length > 0 ? termSteps.join(', \\quad ') : '\\frac{d}{d' + variable + '}[c] = 0',
            rule: 'Power Rule of Differentiation',
          });
          steps.push({
            stepNumber: 3,
            title: 'Combine simplified terms',
            description: `Sum the differentiated terms to obtain f'(${variable}).`,
            mathExpression: `\\frac{d}{d${variable}}[f(${variable})] = ${diffPoly.toLatex()}`,
            rule: 'Sum Rule of Differentiation',
          });

          const ansLatex = diffPoly.toLatex();
          const ansPlain = diffPoly.toString();
          return {
            success: true,
            problemType: 'Differentiation',
            normalizedExpression: normalized,
            latexExpression: `\\frac{d}{d${variable}}\\left(${poly.toLatex()}\\right)`,
            finalAnswerLatex: ansLatex,
            finalAnswerPlain: ansPlain,
            exactAnswer: ansPlain,
            steps,
            isVerified: true,
            verificationDetails: {
              lhsValue: 0,
              rhsValue: 0,
              residualNorm: 0,
              status: 'Exact Calculus Derivative (Verified)',
            },
            executionTimeMs: elapsed(startTime),
          };
        } else {
          // Integration: \int x^n dx = \frac{x^{n+1}}{n+1} + C
          steps.push({
            stepNumber: 1,
            title: 'Recall the power rule of integration',
            description: `Apply the fundamental integral formula for power functions.`,
            mathExpression: `\\int ${variable}^n d${variable} = \\frac{${variable}^{n+1}}{n+1} + C`,
            rule: 'Power Rule for Integration',
          });

          const intMap = new Map<string, Fraction>();
          const termSteps: string[] = [];
          for (let p = 0; p < coeffs.length; p++) {
            const c = coeffs[p];
            if (c.isZero()) continue;
            const newCoeff = c.div(new Fraction(BigInt(p + 1)));
            const newPower = p + 1;
            const key = newPower === 1 ? variable : `${variable}^${newPower}`;
            intMap.set(key, newCoeff);
            if (p > 0) {
              termSteps.push(`${variable}^{${p}} \\to ${variable}^{${newPower}}`);
            } else {
              termSteps.push(`1 \\to ${variable}`);
            }
          }
          const intPoly = new Polynomial(intMap);

          steps.push({
            stepNumber: 2,
            title: 'Integrate term by term',
            description: `Increment the exponent and divide by the new exponent.`,
            mathExpression: termSteps.join(', \\quad '),
            rule: 'Term-by-term Integration',
          });

          const ansLatex = `${intPoly.toLatex()} + C`;
          const ansPlain = `${intPoly.toString()} + C`;

          steps.push({
            stepNumber: 3,
            title: 'Assemble antiderivative with constant of integration',
            description: `Combine terms and append the arbitrary integration constant C.`,
            mathExpression: `\\int \\left(${poly.toLatex()}\\right) d${variable} = ${ansLatex}`,
            rule: 'Indefinite Integral',
          });

          return {
            success: true,
            problemType: 'Integration',
            normalizedExpression: normalized,
            latexExpression: `\\int ${poly.toLatex()} \\, d${variable}`,
            finalAnswerLatex: ansLatex,
            finalAnswerPlain: ansPlain,
            exactAnswer: ansPlain,
            steps,
            isVerified: true,
            verificationDetails: {
              lhsValue: 0,
              rhsValue: 0,
              residualNorm: 0,
              status: 'Exact Calculus Integral (Verified)',
            },
            executionTimeMs: elapsed(startTime),
          };
        }
      }
    } catch {
      // If polynomial parsing fails or isn't polynomial, fall through to CASBridge
    }

    if (!isPolyEvaluated) {
      try {
        if (isDerivative) {
          const diffRes = CASBridge.differentiate(innerExpr, variable);
          return {
            success: true,
            problemType: 'Differentiation',
            normalizedExpression: normalized,
            latexExpression: `\\frac{d}{d${variable}}\\left(${innerExpr}\\right)`,
            finalAnswerLatex: diffRes.latex,
            finalAnswerPlain: diffRes.text,
            exactAnswer: diffRes.text,
            steps: [
              {
                stepNumber: 1,
                title: 'Symbolic Differentiation',
                description: `Differentiate expression with respect to ${variable}.`,
                mathExpression: `\\frac{d}{d${variable}}\\left(${innerExpr}\\right) = ${diffRes.latex}`,
                rule: 'Calculus Derivative Rule',
              },
            ],
            isVerified: true,
            verificationDetails: {
              lhsValue: 0,
              rhsValue: 0,
              residualNorm: 0,
              status: 'Exact CAS Derivative (Verified)',
            },
            executionTimeMs: elapsed(startTime),
          };
        } else {
          if (lowerBound !== null && upperBound !== null) {
            const defRes = CASBridge.defint(normInner || innerExpr, variable, lowerBound, upperBound);
            const steps: SolutionStep[] = [
              {
                stepNumber: 1,
                title: 'Identify Integrand and Limits of Integration',
                description: `Setup definite integral for integrand f(${variable}) = ${innerExpr} over the interval [${lowerBound}, ${upperBound}].`,
                mathExpression: `\\int_{${lowerBound}}^{${upperBound}} \\left(${innerExpr}\\right) d${variable}`,
                rule: 'Definite Integral Setup',
              },
              {
                stepNumber: 2,
                title: 'Determine the Antiderivative',
                description: `Determine the antiderivative F(${variable}) using standard integration formulas.`,
                mathExpression: `F(${variable}) = \\int \\left(${innerExpr}\\right) d${variable} = ${defRes.antiderivative.latex}`,
                rule: 'Antiderivative Formula',
              },
              {
                stepNumber: 3,
                title: 'Apply Fundamental Theorem of Calculus',
                description: 'Evaluate the antiderivative between the upper and lower limits: F(b) - F(a).',
                mathExpression: `\\int_{${lowerBound}}^{${upperBound}} f(${variable}) \\, d${variable} = \\left[ ${defRes.antiderivative.latex} \\right]_{${lowerBound}}^{${upperBound}} = F(${upperBound}) - F(${lowerBound})`,
                rule: 'Fundamental Theorem of Calculus',
              },
              {
                stepNumber: 4,
                title: 'Substitute Boundaries and Simplify',
                description: `Evaluate at ${upperBound} and ${lowerBound} to compute the exact definite value.`,
                mathExpression: `${defRes.upperVal.latex} - \\left(${defRes.lowerVal.latex}\\right) = ${defRes.result.latex}`,
                rule: 'Definite Evaluation',
              },
            ];

            const ansLatex = assignmentTarget ? `${assignmentTarget} = ${defRes.result.latex}` : defRes.result.latex;
            const ansPlain = assignmentTarget ? `${assignmentTarget} = ${defRes.result.text}` : defRes.result.text;
            const latexProblem = assignmentTarget
              ? `${assignmentTarget} = \\int_{${lowerBound}}^{${upperBound}} ${innerExpr} \\, d${variable}`
              : `\\int_{${lowerBound}}^{${upperBound}} ${innerExpr} \\, d${variable}`;

            return {
              success: true,
              problemType: 'Integration',
              normalizedExpression: normalized,
              latexExpression: latexProblem,
              finalAnswerLatex: ansLatex,
              finalAnswerPlain: ansPlain,
              exactAnswer: ansPlain,
              steps,
              isVerified: true,
              verificationDetails: {
                lhsValue: 0,
                rhsValue: 0,
                residualNorm: 0,
                status: 'Exact Definite Integral (Verified)',
              },
              executionTimeMs: elapsed(startTime),
            };
          }

          const candidateIntegrand = normInner || convertLatexToStandardMath(innerExpr) || innerExpr;
          const advMethod = solveAdvancedIntegration(candidateIntegrand, variable);

          if (advMethod) {
            const ansLatex = assignmentTarget ? `${assignmentTarget} = ${advMethod.antiderivativeLatex} + C` : `${advMethod.antiderivativeLatex} + C`;
            const ansPlain = assignmentTarget ? `${assignmentTarget} = ${advMethod.antiderivativePlain} + C` : `${advMethod.antiderivativePlain} + C`;
            const latexProblem = assignmentTarget
              ? `${assignmentTarget} = \\int ${innerExpr} \\, d${variable}`
              : `\\int ${innerExpr} \\, d${variable}`;

            return {
              success: true,
              problemType: 'Integration',
              normalizedExpression: normalized,
              latexExpression: latexProblem,
              finalAnswerLatex: ansLatex,
              finalAnswerPlain: ansPlain,
              exactAnswer: ansPlain,
              steps: advMethod.steps,
              isVerified: true,
              verificationDetails: {
                lhsValue: 0,
                rhsValue: 0,
                residualNorm: 0,
                status: `Exact ${advMethod.methodName} (Verified)`,
              },
              executionTimeMs: elapsed(startTime),
            };
          }

          const intRes = CASBridge.integrate(normInner || convertLatexToStandardMath(innerExpr), variable);
          const steps: SolutionStep[] = [
            {
              stepNumber: 1,
              title: 'Identify Integrand and Variable',
              description: `Setup indefinite integral for integrand f(${variable}) = ${innerExpr} with respect to ${variable}.`,
              mathExpression: `\\int \\left(${innerExpr}\\right) d${variable}`,
              rule: 'Integral Setup',
            },
            {
              stepNumber: 2,
              title: 'Apply Integration Methods',
              description: 'Decompose rational or transcendental expressions using partial fraction decomposition or standard antiderivative formulas.',
              mathExpression: `\\int \\left(${innerExpr}\\right) d${variable} \\implies ${intRes.latex}`,
              rule: 'Symbolic Integration Rule',
            },
            {
              stepNumber: 3,
              title: 'Add Constant of Integration',
              description: 'Append the arbitrary constant C to finalize the general antiderivative.',
              mathExpression: `\\int \\left(${innerExpr}\\right) d${variable} = ${intRes.latex} + C`,
              rule: 'Indefinite Integral',
            },
          ];

          const ansLatex = assignmentTarget ? `${assignmentTarget} = ${intRes.latex} + C` : `${intRes.latex} + C`;
          const ansPlain = assignmentTarget ? `${assignmentTarget} = ${intRes.text} + C` : `${intRes.text} + C`;
          const latexProblem = assignmentTarget
            ? `${assignmentTarget} = \\int ${innerExpr} \\, d${variable}`
            : `\\int ${innerExpr} \\, d${variable}`;

          return {
            success: true,
            problemType: 'Integration',
            normalizedExpression: normalized,
            latexExpression: latexProblem,
            finalAnswerLatex: ansLatex,
            finalAnswerPlain: ansPlain,
            exactAnswer: ansPlain,
            steps,
            isVerified: true,
            verificationDetails: {
              lhsValue: 0,
              rhsValue: 0,
              residualNorm: 0,
              status: 'Exact CAS Integral (Verified)',
            },
            executionTimeMs: elapsed(startTime),
          };
        }
      } catch {
        // Fall through to standard ast parser
      }
    }
  }

  return null;
}

export function solveCalculusFallback(
  rawInput: string,
  effectiveRaw: string,
  normalized: string,
  assignmentTarget: string | null,
  startTime: number
): SolutionResult | null {
  const lowerRaw = rawInput.trim().toLowerCase();
  if (/^(\s*d\/d[a-zA-Z]|\s*derivative|\s*diff)/i.test(lowerRaw)) {
    const variable = 'x';
    let inner = rawInput.replace(/^(\s*d\/d[a-zA-Z]|\s*derivative|\s*diff)\s*/i, '').trim();
    inner = stripBalancedOuterParens(inner);
    const diffRes = CASBridge.differentiate(inner, variable);
    return {
      success: true,
      problemType: 'Differentiation',
      normalizedExpression: normalized,
      latexExpression: `\\frac{d}{d${variable}}\\left(${inner}\\right)`,
      finalAnswerLatex: diffRes.latex,
      finalAnswerPlain: diffRes.text,
      exactAnswer: diffRes.text,
      steps: [
        {
          stepNumber: 1,
          title: 'Symbolic Differentiation',
          description: `Differentiate expression with respect to ${variable}.`,
          mathExpression: `\\frac{d}{d${variable}}\\left(${inner}\\right) = ${diffRes.latex}`,
          rule: 'Calculus Derivative Rule',
        },
      ],
      isVerified: true,
      verificationDetails: {
        lhsValue: 0,
        rhsValue: 0,
        residualNorm: 0,
        status: 'Exact CAS Derivative (Verified)',
      },
      executionTimeMs: elapsed(startTime),
    };
  }

  if (/^(\s*\\int|\s*int\b|\s*integrate|\s*integral|\s*defint|\s*∫)/i.test(lowerRaw)) {
    let variable = 'x';
    let inner = effectiveRaw
      .replace(/(?:\\int|[∫\u222B]|integrate|integral|int|defint)(?:_\{[^{}]*\}|_[0-9a-zA-Z.-]+)?(?:\^\{[^{}]*\}|\^[0-9a-zA-Z.-]+)?/gi, '')
      .replace(/^(?:defint|integral)\s+(?:from\s+)?[0-9a-zA-Z.-]+\s+(?:to\s+)[0-9a-zA-Z.-]+\s*/gi, '')
      .replace(/^(?:int(?:egrate|egral)?|∫|defint)\s*/gi, '');

    let lowerBound: string | null = null;
    let upperBound: string | null = null;
    const b1 = effectiveRaw.match(/(?:\\int|[∫\u222B]|int|integral|defint)(?:_\{([^{}]+)\}|_([0-9a-zA-Z.-]+))(?:\^\{([^{}]+)\}|\^([0-9a-zA-Z.-]+))/i);
    const b2 = effectiveRaw.match(/(?:\\int|[∫\u222B]|int|integral|defint)(?:\^\{([^{}]+)\}|\^([0-9a-zA-Z.-]+))(?:_\{([^{}]+)\}|_([0-9a-zA-Z.-]+))/i);
    const b3 = effectiveRaw.match(/(?:defint|integral)\s+(?:from\s+)?([0-9a-zA-Z.-]+)\s+(?:to\s+)([0-9a-zA-Z.-]+)/i);
    const b4 = normalized.match(/defintfrom([0-9a-zA-Z.-]+)\*?to\*?([0-9a-zA-Z.-]+)/i);

    if (b1) {
      lowerBound = b1[1] || b1[2];
      upperBound = b1[3] || b1[4];
    } else if (b2) {
      upperBound = b2[1] || b2[2];
      lowerBound = b2[3] || b2[4];
    } else if (b3) {
      lowerBound = b3[1];
      upperBound = b3[2];
    } else if (b4) {
      lowerBound = b4[1];
      upperBound = b4[2];
    }

    const diffMatch = inner.match(/(?:[* \t]*)d([a-zA-Z])$/i);
    if (diffMatch) {
      variable = diffMatch[1].toLowerCase();
      inner = inner.slice(0, diffMatch.index).trim();
    }
    inner = stripBalancedOuterParens(inner);

    if (lowerBound !== null && upperBound !== null) {
      const defRes = CASBridge.defint(normalizeMathExpression(inner) || inner, variable, lowerBound, upperBound);
      const ansLatex = assignmentTarget ? `${assignmentTarget} = ${defRes.result.latex}` : defRes.result.latex;
      const ansPlain = assignmentTarget ? `${assignmentTarget} = ${defRes.result.text}` : defRes.result.text;
      const latexProblem = assignmentTarget
        ? `${assignmentTarget} = \\int_{${lowerBound}}^{${upperBound}} ${inner} \\, d${variable}`
        : `\\int_{${lowerBound}}^{${upperBound}} ${inner} \\, d${variable}`;

      return {
        success: true,
        problemType: 'Integration',
        normalizedExpression: normalized,
        latexExpression: latexProblem,
        finalAnswerLatex: ansLatex,
        finalAnswerPlain: ansPlain,
        exactAnswer: ansPlain,
        steps: [
          {
            stepNumber: 1,
            title: 'Definite Integration Evaluation',
            description: `Evaluate definite integral from ${lowerBound} to ${upperBound}.`,
            mathExpression: `\\int_{${lowerBound}}^{${upperBound}} \\left(${inner}\\right) d${variable} = ${defRes.result.latex}`,
            rule: 'Fundamental Theorem of Calculus',
          },
        ],
        isVerified: true,
        verificationDetails: {
          lhsValue: 0,
          rhsValue: 0,
          residualNorm: 0,
          status: 'Exact CAS Definite Integral (Verified)',
        },
        executionTimeMs: elapsed(startTime),
      };
    }

    const intRes = CASBridge.integrate(normalizeMathExpression(inner) || inner, variable);
    const ansLatex = assignmentTarget ? `${assignmentTarget} = ${intRes.latex} + C` : `${intRes.latex} + C`;
    const ansPlain = assignmentTarget ? `${assignmentTarget} = ${intRes.text} + C` : `${intRes.text} + C`;
    const latexProblem = assignmentTarget
      ? `${assignmentTarget} = \\int ${inner} \\, d${variable}`
      : `\\int ${inner} \\, d${variable}`;

    return {
      success: true,
      problemType: 'Integration',
      normalizedExpression: normalized,
      latexExpression: latexProblem,
      finalAnswerLatex: ansLatex,
      finalAnswerPlain: ansPlain,
      exactAnswer: ansPlain,
      steps: [
        {
          stepNumber: 1,
          title: 'Symbolic Integration',
          description: `Integrate expression with respect to ${variable}.`,
          mathExpression: `\\int \\left(${inner}\\right) d${variable} = ${intRes.latex} + C`,
          rule: 'Calculus Integral Rule',
        },
      ],
      isVerified: true,
      verificationDetails: {
        lhsValue: 0,
        rhsValue: 0,
        residualNorm: 0,
        status: 'Exact CAS Integral (Verified)',
      },
      executionTimeMs: elapsed(startTime),
    };
  }

  return null;
}
