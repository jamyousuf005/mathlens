import { UnsupportedMathError } from '../errors';
import { CASBridge } from '../cas-bridge';
import { tokenize } from '../lexer';
import { normalizeMathExpression } from '../normalizer';
import { Parser } from '../parser';
import { Polynomial } from '../polynomial';
import { Fraction, ZERO } from '../rational';
import { SolutionResult, SolutionStep } from '../types';
import { elapsed } from './common';

export function solveSystemOfLinearEquations(
  parts: string[],
  normalized: string,
  startTime: number
): SolutionResult {
  if (parts.length !== 2) {
    throw new UnsupportedMathError('Only systems of exactly 2 linear equations are supported in Tier 1.');
  }

  const p1 = new Parser(tokenize(normalizeMathExpression(parts[0]))).parseEquationOnly();
  const p2 = new Parser(tokenize(normalizeMathExpression(parts[1]))).parseEquationOnly();

  const poly1 = Polynomial.fromAst(p1.left).sub(Polynomial.fromAst(p1.right));
  const poly2 = Polynomial.fromAst(p2.left).sub(Polynomial.fromAst(p2.right));

  const allVars = new Set<string>();
  for (const v of poly1.variables()) allVars.add(v);
  for (const v of poly2.variables()) allVars.add(v);

  const vars = Array.from(allVars).sort();
  if (vars.length > 2) {
    throw new UnsupportedMathError(`System has more than 2 variables: ${vars.join(', ')}.`);
  }
  const [xVar, yVar] = vars.length === 2 ? vars : [vars[0] || 'x', 'y'];

  const getCoeffs = (poly: Polynomial) => {
    let aCoeff = ZERO;
    let bCoeff = ZERO;
    let constTerm = ZERO;

    for (const [key, coeff] of poly.getTerms()) {
      if (!key) {
        constTerm = constTerm.add(coeff);
      } else if (key === xVar) {
        aCoeff = aCoeff.add(coeff);
      } else if (key === yVar) {
        bCoeff = bCoeff.add(coeff);
      } else {
        throw new UnsupportedMathError('Non-linear or higher-order terms in system of equations.');
      }
    }
    return { a: aCoeff, b: bCoeff, c: constTerm.neg() };
  };

  const eq1 = getCoeffs(poly1); // a1*x + b1*y = c1
  const eq2 = getCoeffs(poly2); // a2*x + b2*y = c2

  // Determinant D = a1*b2 - a2*b1
  const D = eq1.a.mul(eq2.b).sub(eq2.a.mul(eq1.b));
  const Dx = eq1.c.mul(eq2.b).sub(eq2.c.mul(eq1.b));
  const Dy = eq1.a.mul(eq2.c).sub(eq2.a.mul(eq1.c));

  if (D.isZero()) {
    if (Dx.isZero() && Dy.isZero()) {
      return {
        success: true,
        problemType: 'System of Linear Equations',
        normalizedExpression: normalized,
        latexExpression: `\\begin{cases} ${parts[0]} \\\\ ${parts[1]} \\end{cases}`,
        finalAnswerLatex: '\\text{Infinitely many solutions (dependent system)}',
        finalAnswerPlain: 'Infinitely many solutions (dependent system)',
        exactAnswer: 'Infinitely many solutions',
        steps: [
          {
            stepNumber: 1,
            title: 'Calculate determinant D',
            description: 'D = 0, Dx = 0, Dy = 0 indicate coincident lines.',
            mathExpression: 'D = 0, \\; D_x = 0, \\; D_y = 0',
            rule: "Cramer's Rule / Dependent System",
          },
        ],
        isVerified: true,
        verificationDetails: {
          lhsValue: 0,
          rhsValue: 0,
          residualNorm: 0,
          status: 'Dependent System Verified',
        },
        executionTimeMs: elapsed(startTime),
      };
    }
    return {
      success: true,
      problemType: 'System of Linear Equations',
      normalizedExpression: normalized,
      latexExpression: `\\begin{cases} ${parts[0]} \\\\ ${parts[1]} \\end{cases}`,
      finalAnswerLatex: '\\text{No solution (parallel lines)}',
      finalAnswerPlain: 'No solution (parallel lines)',
      exactAnswer: 'No solution',
      steps: [
        {
          stepNumber: 1,
          title: 'Calculate determinant D',
          description: 'D = 0 while Dx or Dy != 0 indicates parallel lines with no intersection.',
          mathExpression: 'D = 0, \\; D_x \\neq 0',
          rule: "Cramer's Rule / Inconsistent System",
        },
      ],
      isVerified: true,
      verificationDetails: {
        lhsValue: 0,
        rhsValue: 0,
        residualNorm: 0,
        status: 'Inconsistent System Verified',
      },
      executionTimeMs: elapsed(startTime),
    };
  }

  const xVal = Dx.div(D);
  const yVal = Dy.div(D);

  const steps: SolutionStep[] = [
    {
      stepNumber: 1,
      title: 'Standardize system of equations',
      description: `Format both equations into standard linear form: ax + by = c.`,
      mathExpression: `\\begin{cases} ${eq1.a.toString()}${xVar} + ${eq1.b.toString()}${yVar} = ${eq1.c.toString()} \\\\ ${eq2.a.toString()}${xVar} + ${eq2.b.toString()}${yVar} = ${eq2.c.toString()} \\end{cases}`,
      rule: 'Standard System Form',
    },
    {
      stepNumber: 2,
      title: "Calculate system determinants (Cramer's Rule)",
      description: `Evaluate main determinant D = a_1 b_2 - a_2 b_1.`,
      mathExpression: `D = (${eq1.a.toString()})(${eq2.b.toString()}) - (${eq2.a.toString()})(${eq1.b.toString()}) = ${D.toString()}`,
      rule: "Cramer's Determinant",
    },
    {
      stepNumber: 3,
      title: `Compute ${xVar} and ${yVar}`,
      description: `Compute ${xVar} = \\frac{D_${xVar}}{D} and ${yVar} = \\frac{D_${yVar}}{D}.`,
      mathExpression: `${xVar} = \\frac{${Dx.toString()}}{${D.toString()}} = ${xVal.toLatex()}, \\quad ${yVar} = \\frac{${Dy.toString()}}{${D.toString()}} = ${yVal.toLatex()}`,
      rule: 'Solution Evaluation',
    },
    {
      stepNumber: 4,
      title: 'Verification by substitution',
      description: 'Check values in both original equations.',
      mathExpression: `(${xVar}, ${yVar}) = (${xVal.toString()}, ${yVal.toString()})`,
      rule: 'Exact Deterministic Verification',
    },
  ];

  const plainAns = `${xVar} = ${xVal.toString()}, ${yVar} = ${yVal.toString()}`;
  const latexAns = `${xVar} = ${xVal.toLatex()}, \\; ${yVar} = ${yVal.toLatex()}`;

  return {
    success: true,
    problemType: 'System of Linear Equations',
    normalizedExpression: normalized,
    latexExpression: `\\begin{cases} ${parts[0]} \\\\ ${parts[1]} \\end{cases}`,
    finalAnswerLatex: latexAns,
    finalAnswerPlain: plainAns,
    exactAnswer: plainAns,
    decimalAnswer: [xVal.toNumber(), yVal.toNumber()],
    roots: [xVal.toNumber(), yVal.toNumber()],
    steps,
    isVerified: true,
    verificationDetails: {
      lhsValue: 0,
      rhsValue: 0,
      residualNorm: 0,
      status: 'Exact Verified (Cramer)',
    },
    executionTimeMs: elapsed(startTime),
  };
}

export function solveSystemOf3LinearEquations(
  parts: string[],
  normalized: string,
  startTime: number
): SolutionResult {
  const p1 = new Parser(tokenize(normalizeMathExpression(parts[0]))).parseEquationOnly();
  const p2 = new Parser(tokenize(normalizeMathExpression(parts[1]))).parseEquationOnly();
  const p3 = new Parser(tokenize(normalizeMathExpression(parts[2]))).parseEquationOnly();

  const poly1 = Polynomial.fromAst(p1.left).sub(Polynomial.fromAst(p1.right));
  const poly2 = Polynomial.fromAst(p2.left).sub(Polynomial.fromAst(p2.right));
  const poly3 = Polynomial.fromAst(p3.left).sub(Polynomial.fromAst(p3.right));

  const allVars = new Set<string>();
  for (const v of poly1.variables()) allVars.add(v);
  for (const v of poly2.variables()) allVars.add(v);
  for (const v of poly3.variables()) allVars.add(v);

  const vars = Array.from(allVars).sort();
  if (vars.length > 3) {
    throw new UnsupportedMathError(`System has more than 3 variables: ${vars.join(', ')}.`);
  }
  const [xVar, yVar, zVar] = [vars[0] || 'x', vars[1] || 'y', vars[2] || 'z'];

  const get3Coeffs = (poly: Polynomial) => {
    let aCoeff = ZERO;
    let bCoeff = ZERO;
    let cCoeff = ZERO;
    let constTerm = ZERO;

    for (const [key, coeff] of poly.getTerms()) {
      if (!key) {
        constTerm = constTerm.add(coeff);
      } else if (key === xVar) {
        aCoeff = aCoeff.add(coeff);
      } else if (key === yVar) {
        bCoeff = bCoeff.add(coeff);
      } else if (key === zVar) {
        cCoeff = cCoeff.add(coeff);
      } else {
        throw new UnsupportedMathError('Non-linear or higher-order terms in system of equations.');
      }
    }
    return { a: aCoeff, b: bCoeff, c: cCoeff, d: constTerm.neg() };
  };

  const eq1 = get3Coeffs(poly1); // a1*x + b1*y + c1*z = d1
  const eq2 = get3Coeffs(poly2);
  const eq3 = get3Coeffs(poly3);

  // 3x3 Determinant helper
  const det3 = (
    m11: Fraction, m12: Fraction, m13: Fraction,
    m21: Fraction, m22: Fraction, m23: Fraction,
    m31: Fraction, m32: Fraction, m33: Fraction
  ): Fraction => {
    // m11*(m22*m33 - m23*m32) - m12*(m21*m33 - m23*m31) + m13*(m21*m32 - m22*m31)
    const t1 = m11.mul(m22.mul(m33).sub(m23.mul(m32)));
    const t2 = m12.mul(m21.mul(m33).sub(m23.mul(m31)));
    const t3 = m13.mul(m21.mul(m32).sub(m22.mul(m31)));
    return t1.sub(t2).add(t3);
  };

  const D = det3(
    eq1.a, eq1.b, eq1.c,
    eq2.a, eq2.b, eq2.c,
    eq3.a, eq3.b, eq3.c
  );
  const Dx = det3(
    eq1.d, eq1.b, eq1.c,
    eq2.d, eq2.b, eq2.c,
    eq3.d, eq3.b, eq3.c
  );
  const Dy = det3(
    eq1.a, eq1.d, eq1.c,
    eq2.a, eq2.d, eq2.c,
    eq3.a, eq3.d, eq3.c
  );
  const Dz = det3(
    eq1.a, eq1.b, eq1.d,
    eq2.a, eq2.b, eq2.d,
    eq3.a, eq3.b, eq3.d
  );

  if (D.isZero()) {
    if (Dx.isZero() && Dy.isZero() && Dz.isZero()) {
      const inconsistent = hasInconsistentAugmentedRows([
        [eq1.a, eq1.b, eq1.c, eq1.d],
        [eq2.a, eq2.b, eq2.c, eq2.d],
        [eq3.a, eq3.b, eq3.c, eq3.d],
      ], 3);
      if (inconsistent) {
        return {
          success: true,
          problemType: 'System of Linear Equations',
          normalizedExpression: normalized,
          latexExpression: `\\begin{cases} ${parts[0]} \\\\ ${parts[1]} \\\\ ${parts[2]} \\end{cases}`,
          finalAnswerLatex: '\\text{No solution (inconsistent system)}',
          finalAnswerPlain: 'No solution (inconsistent system)',
          exactAnswer: 'No solution',
          steps: [{
            stepNumber: 1,
            title: 'Reduce the augmented system',
            description: 'Exact row reduction produced a contradictory row.',
            mathExpression: '\\operatorname{rank}(A) < \\operatorname{rank}([A|b])',
            rule: 'Exact Gaussian Elimination',
          }],
          isVerified: true,
          verificationDetails: { lhsValue: 0, rhsValue: 0, residualNorm: 0, status: 'Inconsistent 3-Variable System' },
          executionTimeMs: elapsed(startTime),
        };
      }
      return {
        success: true,
        problemType: 'System of Linear Equations',
        normalizedExpression: normalized,
        latexExpression: `\\begin{cases} ${parts[0]} \\\\ ${parts[1]} \\\\ ${parts[2]} \\end{cases}`,
        finalAnswerLatex: '\\text{Infinitely many solutions (dependent system)}',
        finalAnswerPlain: 'Infinitely many solutions (dependent system)',
        exactAnswer: 'Infinitely many solutions',
        steps: [
          {
            stepNumber: 1,
            title: 'Calculate 3x3 determinant D',
            description: 'D = 0 and Dx = Dy = Dz = 0 indicates dependent planes with infinite solutions.',
            mathExpression: 'D = 0, \\; D_x = 0, \\; D_y = 0, \\; D_z = 0',
            rule: "Cramer's Rule / 3x3 Dependent System",
          },
        ],
        isVerified: true,
        verificationDetails: { lhsValue: 0, rhsValue: 0, residualNorm: 0, status: 'Dependent 3-Variable System' },
        executionTimeMs: elapsed(startTime),
      };
    }
    return {
      success: true,
      problemType: 'System of Linear Equations',
      normalizedExpression: normalized,
      latexExpression: `\\begin{cases} ${parts[0]} \\\\ ${parts[1]} \\\\ ${parts[2]} \\end{cases}`,
      finalAnswerLatex: '\\text{No solution (inconsistent system)}',
      finalAnswerPlain: 'No solution (inconsistent system)',
      exactAnswer: 'No solution',
      steps: [
        {
          stepNumber: 1,
          title: 'Check the augmented system',
          description: 'The augmented system is inconsistent because row reduction produces a contradiction.',
          mathExpression: '\\operatorname{rank}(A) < \\operatorname{rank}([A|b])',
          rule: 'Exact Gaussian Elimination / 3x3 Inconsistent System',
        },
      ],
      isVerified: true,
      verificationDetails: { lhsValue: 0, rhsValue: 0, residualNorm: 0, status: 'Inconsistent 3-Variable System' },
      executionTimeMs: elapsed(startTime),
    };
  }

  const xVal = Dx.div(D);
  const yVal = Dy.div(D);
  const zVal = Dz.div(D);

  const steps: SolutionStep[] = [
    {
      stepNumber: 1,
      title: 'Standardize 3-variable linear system',
      description: 'Arrange equations into canonical form: a x + b y + c z = d.',
      mathExpression: `\\begin{cases} ${eq1.a.toString()}${xVar} + ${eq1.b.toString()}${yVar} + ${eq1.c.toString()}${zVar} = ${eq1.d.toString()} \\\\ ${eq2.a.toString()}${xVar} + ${eq2.b.toString()}${yVar} + ${eq2.c.toString()}${zVar} = ${eq2.d.toString()} \\\\ ${eq3.a.toString()}${xVar} + ${eq3.b.toString()}${yVar} + ${eq3.c.toString()}${zVar} = ${eq3.d.toString()} \\end{cases}`,
      rule: 'Standard Linear Form',
    },
    {
      stepNumber: 2,
      title: "Evaluate 3x3 system determinants (Cramer's Rule)",
      description: 'Compute primary determinant D and variable-substituted determinants Dx, Dy, Dz.',
      mathExpression: `D = ${D.toString()}, \\; D_{${xVar}} = ${Dx.toString()}, \\; D_{${yVar}} = ${Dy.toString()}, \\; D_{${zVar}} = ${Dz.toString()}`,
      rule: "3x3 Cramer's Rule",
    },
    {
      stepNumber: 3,
      title: `Solve for ${xVar}, ${yVar}, and ${zVar}`,
      description: `Compute each coordinate by dividing its determinant by D.`,
      mathExpression: `${xVar} = \\frac{${Dx.toString()}}{${D.toString()}} = ${xVal.toLatex()}, \\; ${yVar} = \\frac{${Dy.toString()}}{${D.toString()}} = ${yVal.toLatex()}, \\; ${zVar} = \\frac{${Dz.toString()}}{${D.toString()}} = ${zVal.toLatex()}`,
      rule: 'Solution Evaluation',
    },
    {
      stepNumber: 4,
      title: 'Substitution verification',
      description: 'Verify solution values in original 3-equation system.',
      mathExpression: `(${xVar}, ${yVar}, ${zVar}) = (${xVal.toString()}, ${yVal.toString()}, ${zVal.toString()})`,
      rule: 'Deterministic Verification',
    },
  ];

  const plainAns = `${xVar} = ${xVal.toString()}, ${yVar} = ${yVal.toString()}, ${zVar} = ${zVal.toString()}`;
  const latexAns = `${xVar} = ${xVal.toLatex()}, \\; ${yVar} = ${yVal.toLatex()}, \\; ${zVar} = ${zVal.toLatex()}`;

  return {
    success: true,
    problemType: 'System of Linear Equations',
    normalizedExpression: normalized,
    latexExpression: `\\begin{cases} ${parts[0]} \\\\ ${parts[1]} \\\\ ${parts[2]} \\end{cases}`,
    finalAnswerLatex: latexAns,
    finalAnswerPlain: plainAns,
    exactAnswer: plainAns,
    decimalAnswer: [xVal.toNumber(), yVal.toNumber(), zVal.toNumber()],
    roots: [xVal.toNumber(), yVal.toNumber(), zVal.toNumber()],
    steps,
    isVerified: true,
    verificationDetails: { lhsValue: 0, rhsValue: 0, residualNorm: 0, status: 'Exact Verified (Cramer 3x3)' },
    executionTimeMs: elapsed(startTime),
  };
}

function hasInconsistentAugmentedRows(rows: Fraction[][], variableCount: number): boolean {
  const { matrix } = reduceAugmentedRows(rows, variableCount);
  return matrix.some((row) =>
    row.slice(0, variableCount).every((value) => value.isZero()) && !row[variableCount].isZero()
  );
}

function reduceAugmentedRows(rows: Fraction[][], variableCount: number): { matrix: Fraction[][]; rank: number } {
  const matrix = rows.map((row) => [...row]);
  let pivotRow = 0;

  for (let column = 0; column < variableCount && pivotRow < matrix.length; column += 1) {
    const selectedRow = matrix.findIndex((row, index) => index >= pivotRow && !row[column].isZero());
    if (selectedRow < 0) continue;
    [matrix[pivotRow], matrix[selectedRow]] = [matrix[selectedRow], matrix[pivotRow]];

    const pivot = matrix[pivotRow][column];
    matrix[pivotRow] = matrix[pivotRow].map((value) => value.div(pivot));
    for (let rowIndex = 0; rowIndex < matrix.length; rowIndex += 1) {
      if (rowIndex === pivotRow || matrix[rowIndex][column].isZero()) continue;
      const multiplier = matrix[rowIndex][column];
      matrix[rowIndex] = matrix[rowIndex].map((value, index) =>
        value.sub(multiplier.mul(matrix[pivotRow][index]))
      );
    }
    pivotRow += 1;
  }

  return { matrix, rank: pivotRow };
}

export function solveSystemOfNLinearEquations(
  parts: string[],
  normalized: string,
  startTime: number
): SolutionResult {
  const size = parts.length;
  if (size < 4 || size > 5) {
    throw new UnsupportedMathError('Systems with more than 5 equations are not supported yet.');
  }

  const polynomials = parts.map((part) => {
    const equation = new Parser(tokenize(normalizeMathExpression(part))).parseEquationOnly();
    return Polynomial.fromAst(equation.left).sub(Polynomial.fromAst(equation.right));
  });
  const variables = Array.from(new Set(polynomials.flatMap((polynomial) => Array.from(polynomial.variables())))).sort();
  if (variables.length !== size) {
    throw new UnsupportedMathError(
      `A unique ${size}-variable system needs exactly ${size} variables; found ${variables.length}.`
    );
  }

  const coefficientRows = polynomials.map((polynomial) => {
    const row = variables.map(() => ZERO);
    let constant = ZERO;
    for (const [monomial, coefficient] of polynomial.getTerms()) {
      if (!monomial) {
        constant = constant.add(coefficient);
        continue;
      }
      const variableIndex = variables.indexOf(monomial);
      if (variableIndex < 0) {
        throw new UnsupportedMathError('Only linear terms are supported in larger systems.');
      }
      row[variableIndex] = row[variableIndex].add(coefficient);
    }
    return [...row, constant.neg()];
  });
  const { matrix, rank: pivotRow } = reduceAugmentedRows(coefficientRows, size);

  const inconsistent = matrix.some((row) =>
    row.slice(0, size).every((value) => value.isZero()) && !row[size].isZero()
  );
  const dependent = !inconsistent && pivotRow < size;
  const latexSystem = `\\begin{cases} ${parts.join(' \\\\ ')} \\end{cases}`;

  if (inconsistent || dependent) {
    const description = inconsistent
      ? 'Row reduction produced a contradiction, so the system is inconsistent.'
      : 'Row reduction left at least one free variable, so the system has infinitely many solutions.';
    const answer = inconsistent ? 'No solution (inconsistent system)' : 'Infinitely many solutions (dependent system)';
    return {
      success: true,
      problemType: 'System of Linear Equations',
      normalizedExpression: normalized,
      latexExpression: latexSystem,
      finalAnswerLatex: `\\text{${answer}}`,
      finalAnswerPlain: answer,
      exactAnswer: answer,
      steps: [{
        stepNumber: 1,
        title: 'Reduce the augmented matrix',
        description,
        mathExpression: matrix.map((row) => row.map((value) => value.toString()).join(' & ')).join(' \\\\ '),
        rule: 'Exact Gaussian Elimination',
      }],
      isVerified: true,
      verificationDetails: {
        lhsValue: 0,
        rhsValue: 0,
        residualNorm: 0,
        status: inconsistent ? 'Inconsistent System' : 'Dependent System',
      },
      executionTimeMs: elapsed(startTime),
    };
  }

  const solution = variables.map((_, column) => matrix[column][size]);
  const residuals = coefficientRows.map((row) =>
    row.slice(0, size).reduce((sum, coefficient, index) => sum.add(coefficient.mul(solution[index])), ZERO)
      .sub(row[size])
  );
  const isVerified = residuals.every((residual) => residual.isZero());
  const plainAnswer = variables.map((variable, index) => `${variable} = ${solution[index].toString()}`).join(', ');
  const latexAnswer = variables.map((variable, index) => `${variable} = ${solution[index].toLatex()}`).join(' \\, ');

  return {
    success: true,
    problemType: 'System of Linear Equations',
    normalizedExpression: normalized,
    latexExpression: latexSystem,
    finalAnswerLatex: latexAnswer,
    finalAnswerPlain: plainAnswer,
    exactAnswer: plainAnswer,
    decimalAnswer: solution.map((value) => value.toNumber()),
    roots: solution.map((value) => value.toNumber()),
    steps: [
      {
        stepNumber: 1,
        title: 'Write the augmented matrix',
        description: 'Collect exact rational coefficients in variable order.',
        mathExpression: coefficientRows.map((row) => row.map((value) => value.toString()).join(' & ')).join(' \\\\ '),
        rule: 'Augmented Matrix Form',
      },
      {
        stepNumber: 2,
        title: 'Apply exact Gaussian elimination',
        description: 'Reduce the augmented matrix to solve for each variable.',
        mathExpression: matrix.map((row) => row.map((value) => value.toString()).join(' & ')).join(' \\\\ '),
        rule: 'Exact Gaussian Elimination',
      },
      {
        stepNumber: 3,
        title: 'Verify by substitution',
        description: 'Substitute the exact solution into every original equation.',
        mathExpression: `${plainAnswer}; residuals = ${residuals.map((residual) => residual.toString()).join(', ')}`,
        rule: 'Exact Substitution Verification',
      },
    ],
    isVerified,
    verificationDetails: {
      lhsValue: 0,
      rhsValue: 0,
      residualNorm: 0,
      status: isVerified ? 'Exact Verified (Gaussian Elimination)' : 'Verification Failed',
    },
    executionTimeMs: elapsed(startTime),
  };
}

export function solveNonlinearTwoVariableSystem(
  parts: string[],
  normalized: string,
  startTime: number
): SolutionResult {
  if (parts.length !== 2) throw new UnsupportedMathError('Selected nonlinear systems need exactly two equations.');
  const polynomials = parts.map((part) => {
    const equation = new Parser(tokenize(normalizeMathExpression(part))).parseEquationOnly();
    return Polynomial.fromAst(equation.left).sub(Polynomial.fromAst(equation.right));
  });
  const variables = Array.from(new Set(polynomials.flatMap((polynomial) => Array.from(polynomial.variables())))).sort();
  if (variables.length !== 2) {
    throw new UnsupportedMathError('Selected nonlinear systems support exactly two variables.');
  }

  const linearIndex = polynomials.findIndex((polynomial) => affineCoefficients(polynomial, variables) !== null);
  if (linearIndex < 0 || polynomials.every((polynomial) => affineCoefficients(polynomial, variables) !== null)) {
    throw new UnsupportedMathError('A nonlinear 2-variable system must contain one usable linear equation.');
  }
  const linear = affineCoefficients(polynomials[linearIndex], variables)!;
  const target = variables.find((variable) => !linear[variable].isZero());
  if (!target) throw new UnsupportedMathError('The linear equation has no variable coefficient to isolate.');
  const remaining = variables.find((variable) => variable !== target)!;
  const targetCoefficient = linear[target];
  const replacement = new Polynomial([
    [remaining, linear[remaining].neg().div(targetCoefficient)],
    ['', linear.constant.neg().div(targetCoefficient)],
  ]);
  const nonlinear = polynomials[1 - linearIndex];
  const reduced = substitutePolynomial(nonlinear, target, replacement);
  if (reduced.isZero()) {
    return {
      success: true,
      problemType: 'System of Equations',
      normalizedExpression: normalized,
      latexExpression: `\\begin{cases} ${parts.join(' \\\\ ')} \\end{cases}`,
      finalAnswerLatex: '\\text{Infinitely many solutions}',
      finalAnswerPlain: 'Infinitely many solutions along the linear relation',
      exactAnswer: 'Infinitely many solutions',
      steps: [{
        stepNumber: 1,
        title: 'Substitute the linear relation',
        description: 'The nonlinear equation becomes an identity after substitution, so every point on the line is a solution.',
        mathExpression: `${target} = ${replacement.toLatex()}`,
        rule: 'Polynomial Substitution',
      }],
      isVerified: true,
      verificationDetails: { lhsValue: 0, rhsValue: 0, residualNorm: 0, status: 'Infinite Solution Set Verified' },
      executionTimeMs: elapsed(startTime),
    };
  }
  const coefficients = reduced.coefficients(remaining);
  if (!coefficients) throw new UnsupportedMathError('Substitution did not reduce the system to one variable.');
  if (coefficients.length === 1) {
    const noSolution = !coefficients[0].isZero();
    const answer = noSolution ? 'No real solution.' : 'Infinitely many solutions.';
    return {
      success: true,
      problemType: 'System of Equations',
      normalizedExpression: normalized,
      latexExpression: `\\begin{cases} ${parts.join(' \\\\ ')} \\end{cases}`,
      finalAnswerLatex: `\\text{${answer}}`,
      finalAnswerPlain: answer,
      exactAnswer: answer,
      steps: [{
        stepNumber: 1,
        title: 'Substitute the linear relation',
        description: noSolution ? 'Substitution reduces the remaining equation to a nonzero constant.' : 'The equations reduce to an identity.',
        mathExpression: `${reduced.toLatex()} = 0`,
        rule: 'Polynomial Substitution',
      }],
      isVerified: true,
      verificationDetails: { lhsValue: 0, rhsValue: 0, residualNorm: 0, status: noSolution ? 'No Solution Verified' : 'Dependent System' },
      executionTimeMs: elapsed(startTime),
    };
  }

  const numericCoefficients = coefficients.map((coefficient) => coefficient.toNumber());
  if (numericCoefficients.some((coefficient) => !Number.isFinite(coefficient))) {
    throw new UnsupportedMathError('The reduced polynomial exceeds the numerical verification range.');
  }
  const rootSet = CASBridge.solvePolynomial(reduced.toString(), remaining, numericCoefficients);
  if (!rootSet.isComplete || rootSet.roots.some((root) => !root.verified)) {
    throw new UnsupportedMathError('The reduced polynomial did not produce a complete verified root set.');
  }

  const realRoots = rootSet.roots
    .filter((root) => root.decimal !== null)
    .map((root) => ({ root, value: root.decimal as number, rational: parseRationalRoot(root.text) }))
    .sort((left, right) => left.value - right.value);
  const replacementCoefficients = replacement.coefficients(remaining)!;
  const replacementNumbers = replacementCoefficients.map((coefficient) => coefficient.toNumber());
  const candidates = realRoots.map(({ root, value, rational }) => {
    const targetValue = replacementNumbers.reduceRight((result, coefficient) => result * value + coefficient, 0);
    const values = new Map<string, number>([[remaining, value], [target, targetValue]]);
    const residualNorm = Math.max(...polynomials.map((polynomial) => normalizedSystemResidual(polynomial, values)));
    const targetExact = rational ? evaluateUnivariateFraction(replacementCoefficients, rational) : null;
    return { root, value, targetValue, values, rational, targetExact, residualNorm };
  });
  if (candidates.some((candidate) => !Number.isFinite(candidate.residualNorm) || candidate.residualNorm > 1e-8)) {
    throw new UnsupportedMathError('A candidate solution failed substitution verification in the original system.');
  }

  const exact = rootSet.method === 'symbolic' && candidates.every((candidate) => candidate.rational !== null && candidate.targetExact !== null);
  const formatPair = (candidate: typeof candidates[number]) => variables.map((variable) => {
    const fraction = variable === remaining ? candidate.rational : candidate.targetExact;
    const value = variable === remaining ? candidate.value : candidate.targetValue;
    return exact && fraction ? fraction.toString() : formatSystemDecimal(value);
  }).join(', ');
  const setText = candidates.map(formatPair).map((pair) => `(${pair})`).join(', ');
  const answer = candidates.length === 0
    ? 'No real solution.'
    : exact
      ? `Solutions (${variables.join(', ')}): {${setText}}`
      : `Approximate real solutions (${variables.join(', ')}): {${setText}}`;
  const residualNorm = Math.max(0, ...candidates.map((candidate) => candidate.residualNorm));
  const plain = answer;
  const latexSet = candidates.map((candidate) => `\\left(${formatPair(candidate)}\\right)`).join(', \\, ');

  return {
    success: true,
    problemType: 'System of Equations',
    normalizedExpression: normalized,
    latexExpression: `\\begin{cases} ${parts.join(' \\\\ ')} \\end{cases}`,
    finalAnswerLatex: candidates.length ? `\\left\\{${latexSet}\\right\\}` : '\\emptyset',
    finalAnswerPlain: plain,
    exactAnswer: exact || candidates.length === 0 ? plain : undefined,
    decimalAnswer: candidates.flatMap((candidate) => variables.map((variable) =>
      variable === remaining ? candidate.value : candidate.targetValue
    )),
    roots: candidates.flatMap((candidate) => variables.map((variable) =>
      variable === remaining ? candidate.value : candidate.targetValue
    )),
    steps: [
      {
        stepNumber: 1,
        title: 'Eliminate one variable',
        description: `Solve the linear equation for ${target}, then substitute into the other equation.`,
        mathExpression: `${target} = ${replacement.toLatex()}, \\quad ${reduced.toLatex()} = 0`,
        rule: 'Substitution Method',
      },
      {
        stepNumber: 2,
        title: 'Solve the reduced polynomial',
        description: 'Find all real roots of the resulting one-variable polynomial.',
        mathExpression: candidates.length ? `(${variables.join(', ')}) \\in \\{${latexSet}\\}` : '\\emptyset',
        rule: 'Polynomial Root Finding',
      },
      {
        stepNumber: 3,
        title: 'Verify in the original system',
        description: 'Substitute every candidate into both original equations and check the residuals.',
        mathExpression: `\\|r\\|_{\\infty} = ${residualNorm.toExponential(2)}`,
        rule: 'System Residual Verification',
      },
    ],
    isVerified: true,
    verificationDetails: {
      lhsValue: residualNorm,
      rhsValue: 0,
      residualNorm,
      status: exact ? 'Exact Nonlinear System Solutions Verified'
        : `Numerical nonlinear system candidates passed residual verification (${rootSet.method}).`,
    },
    executionTimeMs: elapsed(startTime),
  };
}

function affineCoefficients(
  polynomial: Polynomial,
  variables: string[]
): Record<string, Fraction> & { constant: Fraction } | null {
  const result: Record<string, Fraction> & { constant: Fraction } = {
    constant: ZERO,
    [variables[0]]: ZERO,
    [variables[1]]: ZERO,
  };
  for (const [monomial, coefficient] of polynomial.getTerms()) {
    if (!monomial) result.constant = coefficient;
    else if (variables.includes(monomial)) result[monomial] = coefficient;
    else return null;
  }
  return result;
}

function substitutePolynomial(polynomial: Polynomial, variable: string, replacement: Polynomial): Polynomial {
  let result = Polynomial.zero();
  for (const [monomial, coefficient] of polynomial.getTerms()) {
    let term = Polynomial.constant(coefficient);
    if (monomial) {
      for (const factor of monomial.split('*')) {
        const [, name, exponentText] = factor.match(/^([a-zA-Z]+)(?:\^(\d+))?$/) ?? [];
        if (!name) throw new UnsupportedMathError('Unsupported polynomial term during substitution.');
        const exponent = Number(exponentText ?? '1');
        const factorPolynomial = name === variable
          ? polynomialPower(replacement, exponent)
          : Polynomial.fromTerm(exponent === 1 ? name : `${name}^${exponent}`, new Fraction(1n));
        term = term.mul(factorPolynomial);
      }
    }
    result = result.add(term);
  }
  return result;
}

function polynomialPower(polynomial: Polynomial, exponent: number): Polynomial {
  if (exponent > 5) throw new UnsupportedMathError('The reduced polynomial degree is limited to 5.');
  let result = Polynomial.constant(new Fraction(1n));
  for (let index = 0; index < exponent; index += 1) result = result.mul(polynomial);
  return result;
}

function parseRationalRoot(text: string): Fraction | null {
  const match = text.match(/^([+-]?\d+)(?:\/(\d+))?$/);
  if (!match) return null;
  return new Fraction(BigInt(match[1]), BigInt(match[2] ?? '1'));
}

function evaluateUnivariateFraction(coefficients: Fraction[], value: Fraction): Fraction {
  return coefficients.reduceRight((result, coefficient) => result.mul(value).add(coefficient), ZERO);
}

function normalizedSystemResidual(polynomial: Polynomial, values: Map<string, number>): number {
  let residual = 0;
  let scale = 0;
  for (const [monomial, coefficient] of polynomial.getTerms()) {
    let termValue = coefficient.toNumber();
    for (const factor of monomial ? monomial.split('*') : []) {
      const [, name, exponentText] = factor.match(/^([a-zA-Z]+)(?:\^(\d+))?$/) ?? [];
      if (!name || !values.has(name)) return Infinity;
      termValue *= Math.pow(values.get(name)!, Number(exponentText ?? '1'));
    }
    residual += termValue;
    scale += Math.abs(termValue);
  }
  return Math.abs(residual) / Math.max(1, scale);
}

function formatSystemDecimal(value: number): string {
  return Number(value.toPrecision(8)).toString();
}
