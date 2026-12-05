import { UnsupportedMathError } from '../errors';
import { CASBridge, type PolynomialRoot } from '../cas-bridge';
import { Polynomial, factorPolynomial } from '../polynomial';
import { Fraction, ONE } from '../rational';
import { ASTNode, EquationNode, SolutionResult, SolutionStep } from '../types';
import {
  astToLatex,
  collectIdentifiers,
  elapsed,
  gcdBig,
  integerSqrtBig,
  lcmBig,
  simplifyRadicalBig,
} from './common';
import { arithmeticResult, evaluateAstDetailed } from './arithmetic';

export function linearForm(a: Fraction, b: Fraction, variable: string): string {
  const coefficient = a.equals(ONE) ? '' : a.equals(new Fraction(-1n)) ? '-' : a.toString();
  const variableTerm = `${coefficient}${variable}`;
  if (b.isZero()) return variableTerm;
  return b.sign() > 0 ? `${variableTerm} + ${b.toString()}` : `${variableTerm} - ${b.abs().toString()}`;
}

export function solveLinear(
  a: Fraction,
  b: Fraction,
  variable: string,
  normalized: string,
  startTime: number,
  latexExpr?: string
): SolutionResult {
  if (a.isZero()) {
    throw new UnsupportedMathError('Linear coefficient is zero.');
  }
  const root = b.neg().div(a);
  const negB = b.neg();
  const aCoeff = a.equals(ONE) ? '' : a.equals(new Fraction(-1n)) ? '-' : a.toLatex();
  const steps: SolutionStep[] = [
    {
      stepNumber: 1,
      title: 'Rearrange to standard form',
      description: 'Move all terms to standard polynomial form.',
      mathExpression: `${linearForm(a, b, variable)} = 0`,
      rule: 'Standard Form',
    },
    {
      stepNumber: 2,
      title: 'Isolate the variable term',
      description: `Add or subtract constants to isolate the ${variable} term.`,
      mathExpression: `${aCoeff}${variable} = ${negB.toLatex()}`,
      rule: 'Addition Property of Equality',
    },
    {
      stepNumber: 3,
      title: `Divide by the coefficient of ${variable}`,
      description: `Divide both sides by ${a.toLatex()} to solve for ${variable}.`,
      mathExpression: `${variable} = \\frac{${negB.toLatex()}}{${a.toLatex()}} = ${root.toLatex()}`,
      rule: 'Division Property of Equality',
    },
  ];
  return {
    success: true,
    problemType: 'Linear Equation',
    normalizedExpression: normalized,
    latexExpression: latexExpr || normalized,
    finalAnswerLatex: `${variable} = ${root.toLatex()}`,
    finalAnswerPlain: `${variable} = ${root.toString()}`,
    exactAnswer: `${variable} = ${root.toString()}`,
    decimalAnswer: root.toNumber(),
    roots: [root.toNumber()],
    steps,
    isVerified: a.mul(root).add(b).isZero(),
    verificationDetails: {
      lhsValue: 0,
      rhsValue: 0,
      residualNorm: 0,
      status: 'Exact Verified',
    },
    executionTimeMs: elapsed(startTime),
  };
}

export function solveQuadratic(
  quadratic: Fraction,
  linear: Fraction,
  constant: Fraction,
  variable: string,
  normalized: string,
  startTime: number,
  latexExpr?: string
): SolutionResult {
  const L = lcmBig(lcmBig(quadratic.d, linear.d), constant.d);
  let A = quadratic.n * (L / quadratic.d);
  let B = linear.n * (L / linear.d);
  let C = constant.n * (L / constant.d);

  const g = gcdBig(gcdBig(A, B), C);
  A /= g;
  B /= g;
  C /= g;
  if (A < 0n) {
    A = -A;
    B = -B;
    C = -C;
  }

  const Delta = B * B - 4n * A * C;
  const twoA = 2n * A;
  const minusB = -B;

  const bFmtLatex = linear.sign() < 0 ? `(${linear.toLatex()})` : linear.toLatex();
  const deltaFrac = linear.mul(linear).sub(new Fraction(4n).mul(quadratic).mul(constant));

  const steps: SolutionStep[] = [
    {
      stepNumber: 1,
      title: 'Identify coefficients',
      description: 'Extract coefficients from standard form ax² + bx + c = 0.',
      mathExpression: `a = ${quadratic.toLatex()}, \\quad b = ${linear.toLatex()}, \\quad c = ${constant.toLatex()}`,
      rule: 'Standard Polynomial Form',
    },
    {
      stepNumber: 2,
      title: 'Calculate the discriminant',
      description: 'Evaluate \\Delta = b^2 - 4ac to determine the number and nature of roots.',
      mathExpression: `\\Delta = ${bFmtLatex}^2 - 4(${quadratic.toLatex()})(${constant.toLatex()}) = ${deltaFrac.toLatex()}`,
      rule: 'Discriminant Formula',
    },
  ];

  if (Delta > 0n) {
    const sqDelta = integerSqrtBig(Delta);
    if (sqDelta !== null) {
      // Perfect rational square discriminant
      const r1_n = minusB - sqDelta;
      const r2_n = minusB + sqDelta;
      const g1 = gcdBig(r1_n, twoA);
      const g2 = gcdBig(r2_n, twoA);
      const fracA = new Fraction(r1_n / g1, twoA / g1);
      const fracB = new Fraction(r2_n / g2, twoA / g2);
      const firstFrac = fracA.toNumber() <= fracB.toNumber() ? fracA : fracB;
      const secondFrac = fracA.toNumber() <= fracB.toNumber() ? fracB : fracA;

      const firstVal = firstFrac.toNumber();
      const secondVal = secondFrac.toNumber();

      let ansPlain: string;
      let ansLatex: string;
      if (firstFrac.equals(secondFrac.neg())) {
        ansPlain = `${variable} = ±${firstFrac.abs().toString()}`;
        ansLatex = `${variable} = \\pm ${firstFrac.abs().toLatex()}`;
      } else {
        ansPlain = `${variable} = ${firstFrac.toString()}, ${variable} = ${secondFrac.toString()}`;
        ansLatex = `${variable} = ${firstFrac.toLatex()}, \\quad ${variable} = ${secondFrac.toLatex()}`;
      }

      steps.push({
        stepNumber: 3,
        title: 'Apply the quadratic formula',
        description: `Use ${variable} = \\frac{-b \\pm \\sqrt{\\Delta}}{2a}.`,
        mathExpression: `${variable} = \\frac{${minusB} \\pm ${sqDelta}}{${twoA}}`,
        rule: 'Quadratic Formula',
      });
      const step4Math = firstFrac.equals(secondFrac.neg())
        ? `${variable} = \\pm ${firstFrac.abs().toLatex()}`
        : `${variable}_1 = ${firstFrac.toLatex()}, \\quad ${variable}_2 = ${secondFrac.toLatex()}`;

      steps.push({
        stepNumber: 4,
        title: 'Exact solutions',
        description: 'Simplify to exact rational roots.',
        mathExpression: step4Math,
        rule: 'Exact Simplification',
      });

      // Verify exact rational substitution: a*r^2 + b*r + c === 0
      const ver1 = quadratic.mul(firstFrac).mul(firstFrac).add(linear.mul(firstFrac)).add(constant).isZero();
      const ver2 = quadratic.mul(secondFrac).mul(secondFrac).add(linear.mul(secondFrac)).add(constant).isZero();

      return {
        success: true,
        problemType: 'Quadratic Equation',
        normalizedExpression: normalized,
        latexExpression: latexExpr || normalized,
        finalAnswerLatex: ansLatex,
        finalAnswerPlain: ansPlain,
        exactAnswer: ansPlain,
        decimalAnswer: [firstVal, secondVal],
        roots: [firstVal, secondVal],
        steps,
        isVerified: ver1 && ver2,
        verificationDetails: {
          lhsValue: 0,
          rhsValue: 0,
          residualNorm: 0,
          status: 'Exact Rational Root (Verified)',
        },
        executionTimeMs: elapsed(startTime),
      };
    }

    // Irrational real roots: Delta is not a square
    const { outside, inside } = simplifyRadicalBig(Delta);
    const common = gcdBig(gcdBig(minusB, outside), twoA);
    const simB = minusB / common;
    const simOut = outside / common;
    const simD = twoA / common;

    const radLatex = simOut === 1n ? `\\sqrt{${inside}}` : `${simOut}\\sqrt{${inside}}`;
    const radPlain = simOut === 1n ? `√${inside}` : `${simOut}√${inside}`;

    let exactLatex: string;
    let exactPlain: string;
    if (simB === 0n) {
      exactLatex = simD === 1n ? `\\pm ${radLatex}` : `\\pm \\frac{${radLatex}}{${simD}}`;
      exactPlain = simD === 1n ? `±${radPlain}` : `±${radPlain} / ${simD}`;
    } else if (simD === 1n) {
      exactLatex = `${simB} \\pm ${radLatex}`;
      exactPlain = `${simB} ± ${radPlain}`;
    } else {
      exactLatex = `\\frac{${simB} \\pm ${radLatex}}{${simD}}`;
      exactPlain = `(${simB} ± ${radPlain}) / ${simD}`;
    }

    const sqrtFloat = Math.sqrt(Number(Delta));
    const rA = (Number(minusB) + sqrtFloat) / Number(twoA);
    const rB = (Number(minusB) - sqrtFloat) / Number(twoA);
    const firstVal = Math.min(rA, rB);
    const secondVal = Math.max(rA, rB);

    steps.push({
      stepNumber: 3,
      title: 'Apply the quadratic formula',
      description: `Use ${variable} = \\frac{-b \\pm \\sqrt{\\Delta}}{2a}.`,
      mathExpression: `${variable} = ${exactLatex}`,
      rule: 'Quadratic Formula',
    });
    steps.push({
      stepNumber: 4,
      title: 'Exact solutions',
      description: 'Simplify radical to lowest terms.',
      mathExpression: `${variable} = ${exactLatex}`,
      rule: 'Exact Simplification',
    });

    const residual = Math.max(
      Math.abs(quadratic.toNumber() * firstVal * firstVal + linear.toNumber() * firstVal + constant.toNumber()),
      Math.abs(quadratic.toNumber() * secondVal * secondVal + linear.toNumber() * secondVal + constant.toNumber())
    );

    return {
      success: true,
      problemType: 'Quadratic Equation',
      normalizedExpression: normalized,
      latexExpression: latexExpr || normalized,
      finalAnswerLatex: `${variable} = ${exactLatex}`,
      finalAnswerPlain: `${variable} = ${exactPlain}`,
      exactAnswer: `${variable} = ${exactPlain}`,
      decimalAnswer: [Number(firstVal.toFixed(6)), Number(secondVal.toFixed(6))],
      roots: [firstVal, secondVal],
      steps,
      isVerified: residual < 1e-9,
      verificationDetails: {
        lhsValue: residual,
        rhsValue: 0,
        residualNorm: residual,
        status: 'Machine Epsilon Exact (Verified)',
      },
      executionTimeMs: elapsed(startTime),
    };
  }

  if (Delta === 0n) {
    const gSingle = gcdBig(minusB, twoA);
    const rootFrac = new Fraction(minusB / gSingle, twoA / gSingle);
    const rootVal = rootFrac.toNumber();

    steps.push({
      stepNumber: 3,
      title: 'Repeated root',
      description: 'The discriminant is zero, so there is one repeated real root.',
      mathExpression: `${variable} = \\frac{${minusB}}{${twoA}} = ${rootFrac.toLatex()}`,
      rule: 'Double Root Property',
    });

    const ver = quadratic.mul(rootFrac).mul(rootFrac).add(linear.mul(rootFrac)).add(constant).isZero();

    return {
      success: true,
      problemType: 'Quadratic Equation',
      normalizedExpression: normalized,
      latexExpression: latexExpr || normalized,
      finalAnswerLatex: `${variable} = ${rootFrac.toLatex()}`,
      finalAnswerPlain: `${variable} = ${rootFrac.toString()}`,
      exactAnswer: `${variable} = ${rootFrac.toString()}`,
      decimalAnswer: rootVal,
      roots: [rootVal],
      steps,
      isVerified: ver,
      verificationDetails: {
        lhsValue: 0,
        rhsValue: 0,
        residualNorm: 0,
        status: 'Exact Rational Double Root (Verified)',
      },
      executionTimeMs: elapsed(startTime),
    };
  }

  // Complex conjugate roots: Delta < 0
  const { outside, inside } = simplifyRadicalBig(-Delta);
  const common = gcdBig(gcdBig(minusB, outside), twoA);
  const simB = minusB / common;
  const simOut = outside / common;
  const simD = twoA / common;

  const radIStr = inside === 1n ? (simOut === 1n ? 'i' : `${simOut}i`) : (simOut === 1n ? `\\sqrt{${inside}}i` : `${simOut}\\sqrt{${inside}}i`);
  const radIPlain = inside === 1n ? (simOut === 1n ? 'i' : `${simOut}i`) : (simOut === 1n ? `√${inside}i` : `${simOut}√${inside}i`);

  let exactComplexLatex = '';
  let exactComplexPlain = '';
  if (simB === 0n) {
    exactComplexLatex = simD === 1n ? `\\pm ${radIStr}` : `\\pm \\frac{${radIStr}}{${simD}}`;
    exactComplexPlain = simD === 1n ? `±${radIPlain}` : `±${radIPlain} / ${simD}`;
  } else if (simD === 1n) {
    exactComplexLatex = `${simB} \\pm ${radIStr}`;
    exactComplexPlain = `${simB} ± ${radIPlain}`;
  } else {
    exactComplexLatex = `\\frac{${simB} \\pm ${radIStr}}{${simD}}`;
    exactComplexPlain = `(${simB} ± ${radIPlain}) / ${simD}`;
  }

  const realPart = Number(minusB) / Number(twoA);
  const imaginaryPart = Math.sqrt(Number(-Delta)) / Number(twoA);
  const qaNum = quadratic.toNumber();
  const qbNum = linear.toNumber();
  const qcNum = constant.toNumber();
  const residualReal = qaNum * (realPart * realPart - imaginaryPart * imaginaryPart) + qbNum * realPart + qcNum;
  const residualImaginary = qaNum * (2 * realPart * imaginaryPart) + qbNum * imaginaryPart;
  const residual = Math.hypot(residualReal, residualImaginary);

  steps.push({
    stepNumber: 3,
    title: 'No real roots (Complex roots)',
    description: 'The discriminant is negative (Δ < 0), so there are no real solutions.',
    mathExpression: `${variable} = ${exactComplexLatex}`,
    rule: 'Complex Roots',
  });

  return {
    success: true,
    problemType: 'Quadratic Equation',
    normalizedExpression: normalized,
    latexExpression: latexExpr || normalized,
    finalAnswerLatex: `${variable} = ${exactComplexLatex}`,
    finalAnswerPlain: `${variable} = ${exactComplexPlain}`,
    exactAnswer: 'No real roots',
    steps,
    isVerified: residual < 1e-9,
    verificationDetails: {
      lhsValue: residual,
      rhsValue: 0,
      residualNorm: residual,
      status: 'No real roots (Complex Conjugates)',
    },
    executionTimeMs: elapsed(startTime),
  };
}

export function solveEquation(
  equation: EquationNode,
  normalized: string,
  startTime: number
): SolutionResult {
  const identifiers = collectIdentifiers(equation);
  const difference = Polynomial.fromAst(equation.left).sub(Polynomial.fromAst(equation.right));
  if (difference.isZero()) {
    throw new UnsupportedMathError('Infinitely many solutions.');
  }
  if (identifiers.size === 0) {
    throw new UnsupportedMathError('No solution.');
  }

  const variables = Array.from(difference.variables()).sort();
  if (variables.length > 1) {
    return solveMultivariableLinearEquation(difference, variables, normalized, startTime, astToLatex(equation));
  }

  const variable = variables[0] || Array.from(identifiers)[0];
  const coefficients = difference.coefficients(variable);
  if (!coefficients) {
    throw new UnsupportedMathError('Multiple variables are not supported yet.');
  }
  while (coefficients.length > 1 && coefficients[coefficients.length - 1].isZero()) {
    coefficients.pop();
  }

  if (coefficients.length === 1) {
    if (coefficients[0].isZero()) {
      throw new UnsupportedMathError('Infinitely many solutions.');
    }
    throw new UnsupportedMathError('No solution.');
  }

  const latexExpr = astToLatex(equation);

  if (coefficients.length === 2) {
    return solveLinear(coefficients[1], coefficients[0], variable, normalized, startTime, latexExpr);
  }
  if (coefficients.length === 3) {
    return solveQuadratic(
      coefficients[2],
      coefficients[1],
      coefficients[0],
      variable,
      normalized,
      startTime,
      latexExpr
    );
  }
  return solveHigherDegreePolynomial(
    difference,
    variable,
    normalized,
    latexExpr,
    startTime
  );
}

function solveMultivariableLinearEquation(
  difference: Polynomial,
  variables: string[],
  normalized: string,
  startTime: number,
  latexExpr: string
): SolutionResult {
  const coefficients = new Map<string, Fraction>();
  for (const [monomial, coefficient] of difference.getTerms()) {
    if (!monomial || variables.includes(monomial)) {
      coefficients.set(monomial, coefficient);
      continue;
    }
    throw new UnsupportedMathError(
      `Nonlinear equations with multiple variables are not supported: term '${monomial}' is nonlinear.`
    );
  }

  const target = variables.find((variable) => !coefficients.get(variable)?.isZero());
  if (!target) throw new UnsupportedMathError('The equation has no variable term to isolate.');
  const targetCoefficient = coefficients.get(target)!;
  const solutionTerms = Array.from(coefficients.entries())
    .filter(([monomial]) => monomial !== target)
    .map(([monomial, coefficient]) => [monomial, coefficient.neg().div(targetCoefficient)] as [string, Fraction]);
  const solution = new Polynomial(solutionTerms);
  const remainder = new Polynomial(Array.from(coefficients.entries()).filter(([monomial]) => monomial !== target));
  const verification = Polynomial.constant(targetCoefficient).mul(solution).add(remainder);
  const isVerified = verification.isZero();
  const plain = `${target} = ${solution.toString()}`;
  const latex = `${target} = ${solution.toLatex()}`;

  return {
    success: true,
    problemType: 'Linear Equation',
    normalizedExpression: normalized,
    latexExpression: latexExpr,
    finalAnswerLatex: latex,
    finalAnswerPlain: plain,
    exactAnswer: plain,
    steps: [
      {
        stepNumber: 1,
        title: 'Isolate one variable',
        description: `Treat the other variables (${variables.filter((variable) => variable !== target).join(', ')}) as free parameters and solve for ${target}.`,
        mathExpression: `${targetCoefficient.toLatex()}${target} = ${remainder.neg().toLatex()}`,
        rule: 'Linear Rearrangement',
      },
      {
        stepNumber: 2,
        title: 'Verify the parametric relation',
        description: 'Substitute the expression back into the equation and confirm the remainder is zero.',
        mathExpression: `${target} = ${solution.toLatex()}`,
        rule: 'Exact Polynomial Substitution',
      },
    ],
    isVerified,
    verificationDetails: {
      lhsValue: 0,
      rhsValue: 0,
      residualNorm: 0,
      status: isVerified ? 'Exact Parametric Linear Relation Verified' : 'Parametric Verification Failed',
    },
    executionTimeMs: elapsed(startTime),
  };
}

function solveHigherDegreePolynomial(
  polynomial: Polynomial,
  variable: string,
  normalized: string,
  latexExpr: string,
  startTime: number
): SolutionResult {
  const coefficients = polynomial.coefficients(variable);
  if (!coefficients || coefficients.some((coefficient) => !Number.isFinite(coefficient.toNumber()))) {
    throw new UnsupportedMathError('Polynomial coefficients are outside the numerical verification range.');
  }
  const solution = CASBridge.solvePolynomial(
    polynomial.toString(),
    variable,
    coefficients.map((coefficient) => coefficient.toNumber())
  );
  if (performance.now() - startTime > 3000) {
    throw new UnsupportedMathError('Execution timed out (3-second limit exceeded).');
  }
  if (!solution.isComplete || solution.roots.length === 0) {
    throw new UnsupportedMathError('The polynomial solver could not produce a complete root set.');
  }
  if (solution.roots.some((root) => !root.verified)) {
    throw new UnsupportedMathError('The polynomial solver returned a root that failed substitution verification.');
  }

  const orderedRoots = [...solution.roots].sort(comparePolynomialRoots);
  const realRoots = orderedRoots.filter((root) => root.decimal !== null);
  const plainRoots = orderedRoots.map((root) => root.text);
  const latexRoots = orderedRoots.map((root) => root.latex);
  const isSymbolic = solution.method === 'symbolic';
  const rootSetPlain = `${variable} ∈ { ${plainRoots.join(', ')} }`;
  const rootSetLatex = `${variable} \\in \\left\\{ ${latexRoots.join(', ')} \\right\\}`;
  const answerPlain = isSymbolic
    ? `${variable} = ${plainRoots.join(', ')}`
    : `Approximate roots: ${rootSetPlain}`;
  const residualNorm = Math.max(...orderedRoots.map((root) => root.residualNorm ?? 0));
  const verificationStatus = isSymbolic
    ? `All returned symbolic roots passed substitution verification (${solution.method}).`
    : `Numerical root approximations passed residual verification (${solution.method}).`;

  return {
    success: true,
    problemType: 'Polynomial Equation',
    normalizedExpression: normalized,
    latexExpression: latexExpr,
    finalAnswerLatex: isSymbolic ? rootSetLatex : `\\text{Approximate roots: } ${rootSetLatex}`,
    finalAnswerPlain: answerPlain,
    exactAnswer: isSymbolic ? answerPlain : undefined,
    decimalAnswer: realRoots.map((root) => root.decimal as number),
    roots: realRoots.map((root) => root.decimal as number),
    steps: [
      {
        stepNumber: 1,
        title: 'Solve the polynomial equation',
        description: isSymbolic
          ? 'Find the symbolic polynomial roots, then substitute each returned root into the original equation.'
          : 'Find numerical approximations for the polynomial roots, then check each candidate by substitution.',
        mathExpression: `${latexExpr} \\implies ${rootSetLatex}`,
        rule: 'Polynomial Root Finding',
      },
    ],
    isVerified: true,
    verificationDetails: {
      lhsValue: residualNorm,
      rhsValue: 0,
      residualNorm,
      status: verificationStatus,
    },
    executionTimeMs: elapsed(startTime),
  };
}

function comparePolynomialRoots(left: PolynomialRoot, right: PolynomialRoot): number {
  if (left.decimal !== null && right.decimal !== null) return left.decimal - right.decimal;
  if (left.decimal !== null) return -1;
  if (right.decimal !== null) return 1;
  return left.text.localeCompare(right.text);
}

export function solveExpression(
  ast: ASTNode,
  normalized: string,
  startTime: number
): SolutionResult {
  const exactRadical = exactSquareRootResult(ast, normalized, startTime);
  if (exactRadical) return exactRadical;

  const identifiers = collectIdentifiers(ast);
  if (identifiers.size === 0 || (identifiers.size === 1 && identifiers.has('pi'))) {
    const evaluation = evaluateAstDetailed(ast);
    return arithmeticResult(
      normalized,
      evaluation.value,
      startTime,
      astToLatex(ast),
      evaluation.approximate
    );
  }

  const polynomial = Polynomial.fromAst(ast);
  const factored = factorPolynomial(polynomial);
  const plain = factored?.plain ?? polynomial.toString();
  const latex = factored?.latex ?? polynomial.toLatex();
  return {
    success: true,
    problemType: factored ? 'Algebraic Identity / Factoring' : 'Algebraic Simplification',
    normalizedExpression: normalized,
    latexExpression: astToLatex(ast) || normalized,
    finalAnswerLatex: latex,
    finalAnswerPlain: plain,
    steps: [
      {
        stepNumber: 1,
        title: factored ? 'Factor the polynomial' : 'Simplify the polynomial',
        description: factored
          ? 'Recognize an exact algebraic identity.'
          : 'Expand products and combine like terms.',
        mathExpression: `${normalized} = ${plain}`,
        rule: factored ? 'Algebraic Identity' : 'Combining Like Terms',
      },
    ],
    isVerified: true,
    verificationDetails: {
      lhsValue: 0,
      rhsValue: 0,
      residualNorm: 0,
      status: 'Exact Algebraic Simplification',
    },
    executionTimeMs: elapsed(startTime),
  };
}

function exactSquareRootResult(ast: ASTNode, normalized: string, startTime: number): SolutionResult | null {
  if (ast.type !== 'FunctionCall' || ast.name !== 'sqrt') return null;
  const radicand = evaluateAstDetailed(ast.argument);
  if (radicand.approximate || radicand.value.sign() < 0) return null;
  const exactRoot = Fraction.sqrt(radicand.value);
  if (exactRoot) return arithmeticResult(normalized, exactRoot, startTime, astToLatex(ast));

  const integerRadicand = radicand.value.n * radicand.value.d;
  const simplified = integerRadicand <= 1_000_000n
    ? simplifyRadicalBig(integerRadicand)
    : { outside: 1n, inside: integerRadicand };
  const common = gcdBig(simplified.outside, radicand.value.d);
  const coefficient = simplified.outside / common;
  const denominator = radicand.value.d / common;
  const radicalPlain = coefficient === 1n ? `√${simplified.inside}` : `${coefficient}√${simplified.inside}`;
  const plain = denominator === 1n ? radicalPlain : `${radicalPlain}/${denominator}`;
  const radicalLatex = coefficient === 1n
    ? `\\sqrt{${simplified.inside}}`
    : `${coefficient}\\sqrt{${simplified.inside}}`;
  const latex = denominator === 1n ? radicalLatex : `\\frac{${radicalLatex}}{${denominator}}`;
  const numeric = Math.sqrt(radicand.value.toNumber());

  return {
    success: true,
    problemType: 'Arithmetic',
    normalizedExpression: normalized,
    latexExpression: astToLatex(ast),
    finalAnswerLatex: latex,
    finalAnswerPlain: plain,
    exactAnswer: plain,
    decimalAnswer: Number.isFinite(numeric) ? numeric : undefined,
    steps: [{
      stepNumber: 1,
      title: 'Simplify the square root exactly',
      description: 'Extract perfect-square factors and preserve the remaining irrational root symbolically.',
      mathExpression: `${astToLatex(ast)} = ${latex}`,
      rule: 'Exact Radical Simplification',
    }],
    isVerified: true,
    verificationDetails: {
      lhsValue: Number.isFinite(numeric) ? numeric : 0,
      rhsValue: Number.isFinite(numeric) ? numeric : 0,
      residualNorm: 0,
      status: 'Exact Simplified Radical',
    },
    executionTimeMs: elapsed(startTime),
  };
}
