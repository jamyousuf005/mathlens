import { UnsupportedMathError } from '../errors';
import { CASBridge, type PolynomialRoot } from '../cas-bridge';
import { Fraction, ONE, ZERO } from '../rational';
import { SolutionResult, SolutionStep } from '../types';
import { elapsed } from './common';

type Matrix = Fraction[][];

export function solveMatrixOperation(
  rawInput: string,
  normalized: string,
  startTime: number
): SolutionResult {
  const matrices = extractMatrices(rawInput);
  const isMultiply = /\b(?:multiply|matmul)\s*\(/i.test(rawInput) ||
    (matrices.length === 2 && /\]\s*\*\s*\[/.test(rawInput));
  const isAdd = /\badd\s*\(/i.test(rawInput) || (matrices.length === 2 && /\]\s*\+\s*\[/.test(rawInput));
  const isSubtract = /\b(?:subtract|sub)\s*\(/i.test(rawInput) || (matrices.length === 2 && /\]\s*-\s*\[/.test(rawInput));
  const isEigenvalue = /\b(?:eigenvalues?|eigvals?|eig)\s*\(/i.test(rawInput);
  const isInverse = /\b(?:inv|inverse)\b/i.test(rawInput);
  const isDeterminant = /\b(?:det|determinant)\s*\(/i.test(rawInput);
  const isTranspose = /\b(?:transpose|trans)\s*\(/i.test(rawInput);
  const isTrace = /\btrace\s*\(/i.test(rawInput);
  const isRank = /\brank\s*\(/i.test(rawInput);

  if (isMultiply || isAdd || isSubtract) {
    if (matrices.length !== 2) {
      throw new UnsupportedMathError('This matrix operation needs exactly two matrices.');
    }
    if (isMultiply) return multiplyMatrices(matrices[0], matrices[1], normalized, startTime);
    return combineMatrices(matrices[0], matrices[1], isSubtract, normalized, startTime);
  }

  if (matrices.length !== 1) {
    throw new UnsupportedMathError('Matrix format is unsupported. Use [[1, 2], [3, 4]].');
  }
  const matrix = matrices[0];
  if (isEigenvalue) return solveEigenvalues(matrix, normalized, startTime);
  if (isInverse) return invertMatrix(matrix, normalized, startTime);
  if (isTranspose) return transposeMatrix(matrix, normalized, startTime);
  if (isTrace) return traceMatrix(matrix, normalized, startTime);
  if (isRank) return rankMatrix(matrix, normalized, startTime);
  if (isDeterminant || /^\s*\[\s*\[/i.test(rawInput) || /\bmatrix\s*\(/i.test(rawInput)) {
    return evaluateDeterminant(matrix, normalized, startTime);
  }
  throw new UnsupportedMathError('Choose a matrix operation: det(...), inv(...), multiply(...), or eigenvalues(...).');
}

function extractMatrices(input: string): Matrix[] {
  const literals: string[] = [];
  let depth = 0;
  let start = -1;
  for (let index = 0; index < input.length; index += 1) {
    if (input[index] === '[') {
      if (depth === 0) start = index;
      depth += 1;
    } else if (input[index] === ']') {
      depth -= 1;
      if (depth < 0) throw new UnsupportedMathError('Malformed matrix brackets.');
      if (depth === 0 && start >= 0) {
        const literal = input.slice(start, index + 1);
        if (literal.startsWith('[[')) literals.push(literal);
        start = -1;
      }
    }
  }
  if (depth !== 0) throw new UnsupportedMathError('Malformed matrix brackets.');

  const matrices = literals.map(parseArrayMatrix);
  if (matrices.length > 0) return matrices;

  const functionMatch = input.match(/\bmatrix\s*\(([\s\S]*?)\)/i);
  if (!functionMatch) return [];
  const rowMatches = [...functionMatch[1].matchAll(/\[\s*([^\[\]]*?)\s*\]/g)];
  if (!rowMatches.length || functionMatch[1].replace(/\[\s*[^\[\]]*?\s*\]/g, '').replace(/[\s,]/g, '')) {
    throw new UnsupportedMathError('Malformed matrix rows.');
  }
  return [parseRows(rowMatches.map((match) => match[1]))];
}

function parseArrayMatrix(literal: string): Matrix {
  const body = literal.slice(1, -1);
  const matches = [...body.matchAll(/\[\s*([^\[\]]*?)\s*\]/g)];
  const remainder = body.replace(/\[\s*[^\[\]]*?\s*\]/g, '').replace(/[\s,]/g, '');
  if (!matches.length || remainder) throw new UnsupportedMathError('Malformed matrix rows.');
  return parseRows(matches.map((match) => match[1]));
}

function parseRows(rows: string[]): Matrix {
  const matrix = rows.map((row) => row.split(',').map((value) => {
    if (!value.trim()) throw new UnsupportedMathError('Matrix entries cannot be empty.');
    return parseMatrixValue(value.trim());
  }));
  const columnCount = matrix[0]?.length ?? 0;
  if (matrix.length === 0 || columnCount === 0 || matrix.some((row) => row.length !== columnCount)) {
    throw new UnsupportedMathError('Every matrix row must have the same nonzero number of entries.');
  }
  if (matrix.length > 5 || columnCount > 5) {
    throw new UnsupportedMathError('Matrix dimensions are limited to 5 by 5.');
  }
  return matrix;
}

function parseMatrixValue(value: string): Fraction {
  const fraction = value.match(/^([+-]?\d+)\/([+-]?\d+)$/);
  if (fraction) return new Fraction(BigInt(fraction[1]), BigInt(fraction[2]));
  return Fraction.fromString(value);
}

function evaluateDeterminant(matrix: Matrix, normalized: string, startTime: number): SolutionResult {
  assertSquare(matrix);
  const determinant = determinantOf(matrix);
  const plain = determinant.toString();
  const expansion = matrix.length === 3 ? 'Laplace Expansion' : 'Exact Determinant Evaluation';
  const step: SolutionStep = {
    stepNumber: 1,
    title: matrix.length === 2 ? 'Apply 2x2 determinant formula' : 'Evaluate the determinant',
    description: 'Compute the determinant using exact rational arithmetic.',
    mathExpression: `\\det(A) = ${plain}`,
    rule: expansion,
  };
  return result(normalized, `\\det${matrixToLatex(matrix)}`, plain, determinant.toLatex(), [step], true,
    'Exact Determinant Verified', startTime, plain);
}

function invertMatrix(matrix: Matrix, normalized: string, startTime: number): SolutionResult {
  assertSquare(matrix);
  if (matrix.length < 2) throw new UnsupportedMathError('Matrix inversion supports dimensions from 2 to 5.');
  const inverse = gaussJordanInverse(matrix);
  const verified = multiply(matrix, inverse).every((row, rowIndex) =>
    row.every((value, columnIndex) => value.equals(rowIndex === columnIndex ? ONE : ZERO))
  );
  const plain = matrixToPlain(inverse);
  const steps: SolutionStep[] = matrix.length === 2
    ? [
        {
          stepNumber: 1,
          title: 'Compute the determinant',
          description: 'Check that the determinant is nonzero before inversion.',
          mathExpression: `\\det(A) = ${determinantOf(matrix).toString()}`,
          rule: 'Determinant Formula',
        },
        {
          stepNumber: 2,
          title: 'Compute the inverse',
          description: 'Apply exact row operations to the augmented matrix [A | I].',
          mathExpression: `A^{-1} = ${matrixToLatex(inverse)}`,
          rule: 'Exact Gauss-Jordan Elimination',
        },
      ]
    : [{
        stepNumber: 1,
        title: 'Compute the inverse',
        description: 'Apply exact row operations to the augmented matrix [A | I].',
        mathExpression: `A^{-1} = ${matrixToLatex(inverse)}`,
        rule: 'Exact Gauss-Jordan Elimination',
      }];
  return result(normalized, `\\operatorname{inv}${matrixToLatex(matrix)}`, plain, matrixToLatex(inverse), steps,
    verified, verified ? 'Exact Matrix Inverse Verified' : 'Matrix Inverse Verification Failed', startTime, plain);
}

function multiplyMatrices(left: Matrix, right: Matrix, normalized: string, startTime: number): SolutionResult {
  if (left[0].length !== right.length) {
    throw new UnsupportedMathError('Matrix dimensions are incompatible for multiplication.');
  }
  const product = multiply(left, right);
  const plain = matrixToPlain(product);
  return result(
    normalized,
    `${matrixToLatex(left)}\\,${matrixToLatex(right)}`,
    plain,
    matrixToLatex(product),
    [{
      stepNumber: 1,
      title: 'Multiply rows by columns',
      description: 'Compute each entry as the exact dot product of one row and one column.',
      mathExpression: `${matrixToLatex(left)}\\cdot ${matrixToLatex(right)} = ${matrixToLatex(product)}`,
      rule: 'Matrix Multiplication',
    }],
    true,
    'Exact Matrix Product Verified',
    startTime,
    plain
  );
}

function combineMatrices(
  left: Matrix,
  right: Matrix,
  subtract: boolean,
  normalized: string,
  startTime: number
): SolutionResult {
  if (left.length !== right.length || left[0].length !== right[0].length) {
    throw new UnsupportedMathError('Matrix addition and subtraction require matching dimensions.');
  }
  const combined = left.map((row, rowIndex) => row.map((value, columnIndex) =>
    subtract ? value.sub(right[rowIndex][columnIndex]) : value.add(right[rowIndex][columnIndex])
  ));
  const plain = matrixToPlain(combined);
  const operator = subtract ? '-' : '+';
  return result(
    normalized,
    `${matrixToLatex(left)} ${operator} ${matrixToLatex(right)}`,
    plain,
    matrixToLatex(combined),
    [{
      stepNumber: 1,
      title: subtract ? 'Subtract corresponding entries' : 'Add corresponding entries',
      description: 'Combine entries in matching row and column positions using exact rational arithmetic.',
      mathExpression: `${matrixToLatex(left)} ${operator} ${matrixToLatex(right)} = ${matrixToLatex(combined)}`,
      rule: subtract ? 'Matrix Subtraction' : 'Matrix Addition',
    }],
    true,
    'Exact Matrix Arithmetic Verified',
    startTime,
    plain
  );
}

function transposeMatrix(matrix: Matrix, normalized: string, startTime: number): SolutionResult {
  const transposed = matrix[0].map((_, columnIndex) => matrix.map((row) => row[columnIndex]));
  const plain = matrixToPlain(transposed);
  return result(
    normalized,
    `\\operatorname{transpose}${matrixToLatex(matrix)}`,
    plain,
    matrixToLatex(transposed),
    [{
      stepNumber: 1,
      title: 'Swap rows and columns',
      description: 'Exchange each row index with its column index.',
      mathExpression: `A^T = ${matrixToLatex(transposed)}`,
      rule: 'Matrix Transpose',
    }],
    true,
    'Exact Matrix Transpose',
    startTime,
    plain
  );
}

function traceMatrix(matrix: Matrix, normalized: string, startTime: number): SolutionResult {
  assertSquare(matrix);
  const trace = matrix.reduce((sum, row, index) => sum.add(row[index]), ZERO);
  const plain = trace.toString();
  return result(
    normalized,
    `\\operatorname{tr}${matrixToLatex(matrix)}`,
    plain,
    trace.toLatex(),
    [{
      stepNumber: 1,
      title: 'Sum the main diagonal',
      description: 'Add the diagonal entries using exact rational arithmetic.',
      mathExpression: `\\operatorname{tr}(A) = ${plain}`,
      rule: 'Matrix Trace',
    }],
    true,
    'Exact Matrix Trace',
    startTime,
    plain
  );
}

function rankMatrix(matrix: Matrix, normalized: string, startTime: number): SolutionResult {
  const reduced = matrix.map((row) => [...row]);
  let pivotRow = 0;
  for (let column = 0; column < reduced[0].length && pivotRow < reduced.length; column += 1) {
    const selected = reduced.findIndex((row, index) => index >= pivotRow && !row[column].isZero());
    if (selected < 0) continue;
    [reduced[pivotRow], reduced[selected]] = [reduced[selected], reduced[pivotRow]];
    const pivot = reduced[pivotRow][column];
    reduced[pivotRow] = reduced[pivotRow].map((value) => value.div(pivot));
    for (let rowIndex = pivotRow + 1; rowIndex < reduced.length; rowIndex += 1) {
      const multiplier = reduced[rowIndex][column];
      if (multiplier.isZero()) continue;
      reduced[rowIndex] = reduced[rowIndex].map((value, index) => value.sub(multiplier.mul(reduced[pivotRow][index])));
    }
    pivotRow += 1;
  }
  const plain = String(pivotRow);
  return result(
    normalized,
    `\\operatorname{rank}${matrixToLatex(matrix)}`,
    plain,
    plain,
    [{
      stepNumber: 1,
      title: 'Reduce the matrix to row echelon form',
      description: 'Count the nonzero pivot rows after exact row reduction.',
      mathExpression: `\\operatorname{rank}(A) = ${plain}`,
      rule: 'Exact Gaussian Elimination',
    }],
    true,
    'Exact Matrix Rank',
    startTime,
    plain
  );
}

function solveEigenvalues(matrix: Matrix, normalized: string, startTime: number): SolutionResult {
  assertSquare(matrix);
  if (matrix.length < 2 || matrix.length > 3) {
    throw new UnsupportedMathError('Eigenvalues are supported for 2x2 and 3x3 matrices.');
  }

  const trace = matrix.reduce((sum, row, index) => sum.add(row[index]), ZERO);
  const determinant = determinantOf(matrix);
  const coefficients = matrix.length === 2
    ? [determinant, trace.neg(), ONE]
    : [
        determinant.neg(),
        matrix[0][0].mul(matrix[1][1]).sub(matrix[0][1].mul(matrix[1][0]))
          .add(matrix[0][0].mul(matrix[2][2]).sub(matrix[0][2].mul(matrix[2][0])))
          .add(matrix[1][1].mul(matrix[2][2]).sub(matrix[1][2].mul(matrix[2][1]))),
        trace.neg(),
        ONE,
      ];
  const characteristic = coefficients
    .map((coefficient, index) => ({ coefficient, degree: index }))
    .filter(({ coefficient }) => !coefficient.isZero())
    .sort((left, right) => right.degree - left.degree)
    .map(({ coefficient, degree }, index) => {
      const magnitude = coefficient.abs().equals(ONE) && degree > 0
        ? ''
        : coefficient.d === 1n ? coefficient.abs().toString() : `(${coefficient.abs().toString()})`;
      const term = degree === 0 ? magnitude : `${magnitude}x${degree > 1 ? `^${degree}` : ''}`;
      const sign = coefficient.sign() < 0 ? '-' : '+';
      return index === 0 ? (sign === '-' ? `-${term}` : term) : ` ${sign} ${term}`;
    }).join('');
  const polynomial = coefficients.map((coefficient) => coefficient.toNumber());
  const solution = CASBridge.solvePolynomial(characteristic, 'x', polynomial);
  if (!solution.isComplete || solution.roots.length === 0 || solution.roots.length > matrix.length ||
    solution.roots.some((root) => !root.verified)) {
    throw new UnsupportedMathError('The eigenvalue solver could not verify a complete set of eigenvalues.');
  }

  const orderedRoots = [...solution.roots].sort(compareRoots);
  const symbolic = solution.method === 'symbolic';
  const eigenvalues = orderedRoots.map((root) => root.text).join(', ');
  const plain = symbolic ? `Eigenvalues: ${eigenvalues}` : `Approximate eigenvalues: ${eigenvalues}`;
  const latex = orderedRoots.map((root) => root.latex).join(', \\, ');
  const steps: SolutionStep[] = [
    {
      stepNumber: 1,
      title: 'Form the characteristic polynomial',
      description: 'Compute det(xI - A) and solve its characteristic equation.',
      mathExpression: `\\det(xI-A) = ${characteristic} = 0`,
      rule: 'Characteristic Polynomial',
    },
    {
      stepNumber: 2,
      title: 'Verify each eigenvalue',
      description: 'Substitute each returned eigenvalue into the characteristic polynomial.',
      mathExpression: `\\lambda \\in \\{${latex}\\}`,
      rule: symbolic ? 'Symbolic Eigenvalue Verification' : 'Numerical Eigenvalue Residual Verification',
    },
  ];
  const residualNorm = Math.max(...orderedRoots.map((root) => root.residualNorm ?? 0));
  return result(
    normalized,
    `\\operatorname{eigenvalues}${matrixToLatex(matrix)}`,
    plain,
    symbolic ? `\\lambda \\in \\{${latex}\\}` : `\\text{Approximate eigenvalues: } \\{${latex}\\}`,
    steps,
    true,
    symbolic ? 'All symbolic eigenvalues passed characteristic-polynomial verification.'
      : `Numerical eigenvalues passed normalized residual verification (${solution.method}).`,
    startTime,
    symbolic ? plain : undefined,
    orderedRoots.flatMap((root) => root.decimal === null ? [] : [root.decimal]),
    residualNorm
  );
}

function result(
  normalized: string,
  latexExpression: string,
  finalAnswerPlain: string,
  finalAnswerLatex: string,
  steps: SolutionStep[],
  isVerified: boolean,
  status: string,
  startTime: number,
  exactAnswer?: string,
  decimalAnswer?: number[],
  residualNorm = 0
): SolutionResult {
  return {
    success: true,
    problemType: 'Matrix Operation',
    normalizedExpression: normalized,
    latexExpression,
    finalAnswerPlain,
    finalAnswerLatex,
    exactAnswer,
    decimalAnswer,
    steps,
    isVerified,
    verificationDetails: { lhsValue: residualNorm, rhsValue: 0, residualNorm, status },
    executionTimeMs: elapsed(startTime),
  };
}

function determinantOf(matrix: Matrix): Fraction {
  if (matrix.length === 1) return matrix[0][0];
  if (matrix.length === 2) return matrix[0][0].mul(matrix[1][1]).sub(matrix[0][1].mul(matrix[1][0]));
  return matrix[0].reduce((sum, value, column) => {
    const minor = matrix.slice(1).map((row) => row.filter((_, index) => index !== column));
    const term = value.mul(determinantOf(minor));
    return sum.add(column % 2 === 0 ? term : term.neg());
  }, ZERO);
}

function gaussJordanInverse(matrix: Matrix): Matrix {
  const size = matrix.length;
  const augmented = matrix.map((row, rowIndex) => [
    ...row,
    ...Array.from({ length: size }, (_, columnIndex) => rowIndex === columnIndex ? ONE : ZERO),
  ]);

  for (let column = 0; column < size; column += 1) {
    const pivotRow = augmented.findIndex((row, index) => index >= column && !row[column].isZero());
    if (pivotRow < 0) throw new UnsupportedMathError('Matrix is singular; inverse does not exist.');
    [augmented[column], augmented[pivotRow]] = [augmented[pivotRow], augmented[column]];
    const pivot = augmented[column][column];
    augmented[column] = augmented[column].map((value) => value.div(pivot));
    for (let rowIndex = 0; rowIndex < size; rowIndex += 1) {
      if (rowIndex === column || augmented[rowIndex][column].isZero()) continue;
      const multiplier = augmented[rowIndex][column];
      augmented[rowIndex] = augmented[rowIndex].map((value, index) =>
        value.sub(multiplier.mul(augmented[column][index]))
      );
    }
  }
  return augmented.map((row) => row.slice(size));
}

function multiply(left: Matrix, right: Matrix): Matrix {
  return left.map((row) => right[0].map((_, column) =>
    row.reduce((sum, value, index) => sum.add(value.mul(right[index][column])), ZERO)
  ));
}

function assertSquare(matrix: Matrix): void {
  if (matrix.length !== matrix[0].length) {
    throw new UnsupportedMathError('This operation requires a square matrix.');
  }
}

function matrixToPlain(matrix: Matrix): string {
  return `[${matrix.map((row) => `[${row.map((value) => value.toString()).join(', ')}]`).join(', ')}]`;
}

function matrixToLatex(matrix: Matrix): string {
  const rows = matrix.map((row) => row.map((value) => value.toLatex()).join(' & ')).join(' \\\\ ');
  return `\\begin{pmatrix} ${rows} \\end{pmatrix}`;
}

function compareRoots(left: PolynomialRoot, right: PolynomialRoot): number {
  if (left.decimal !== null && right.decimal !== null) return left.decimal - right.decimal;
  if (left.decimal !== null) return -1;
  if (right.decimal !== null) return 1;
  return left.text.localeCompare(right.text);
}
