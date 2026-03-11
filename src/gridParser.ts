/**
 * Crossword grid parser: detects grid structure from an image,
 * extracts letters via OCR, and numbers clues per crossword rules.
 */

import Tesseract from "tesseract.js";

export interface ClueEntry {
  number: number;
  direction: "A" | "D";
  word: string;
}

export interface GridCell {
  row: number;
  col: number;
  isBlack: boolean;
  letter: string;
  clueNumber: number | null;
}

export interface ParseProgress {
  stage: string;
  percent: number;
}

/**
 * Detect grid dimensions and cell boundaries from the image.
 * Uses edge detection to find the grid lines.
 */
function detectGrid(
  imageData: ImageData,
  width: number,
  height: number
): { rows: number; cols: number; cellSize: number; offsetX: number; offsetY: number } {
  const data = imageData.data;

  // Convert to grayscale and find horizontal/vertical line density
  const isBlackPixel = (x: number, y: number): boolean => {
    const i = (y * width + x) * 4;
    const brightness = (data[i] + data[i + 1] + data[i + 2]) / 3;
    return brightness < 80;
  };

  // Scan for vertical black line density (columns of mostly-black pixels)
  const verticalDensity: number[] = new Array(width).fill(0);
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      if (isBlackPixel(x, y)) verticalDensity[x]++;
    }
  }

  // Scan for horizontal black line density
  const horizontalDensity: number[] = new Array(height).fill(0);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (isBlackPixel(x, y)) horizontalDensity[y]++;
    }
  }

  // Find grid lines: positions where density is high (> 50% of dimension)
  const vThreshold = height * 0.3;
  const hThreshold = width * 0.3;

  const verticalLines = findPeaks(verticalDensity, vThreshold);
  const horizontalLines = findPeaks(horizontalDensity, hThreshold);

  // Grid dimensions from line count
  const cols = verticalLines.length - 1;
  const rows = horizontalLines.length - 1;

  // Calculate cell size from average spacing
  const cellWidth = cols > 0
    ? (verticalLines[verticalLines.length - 1] - verticalLines[0]) / cols
    : width / 15;
  const cellHeight = rows > 0
    ? (horizontalLines[horizontalLines.length - 1] - horizontalLines[0]) / rows
    : height / 15;
  const cellSize = Math.round((cellWidth + cellHeight) / 2);

  const offsetX = verticalLines.length > 0 ? verticalLines[0] : 0;
  const offsetY = horizontalLines.length > 0 ? horizontalLines[0] : 0;

  return {
    rows: Math.max(rows, 1),
    cols: Math.max(cols, 1),
    cellSize,
    offsetX,
    offsetY,
  };
}

/**
 * Find peak positions in a density array (grid line positions).
 */
function findPeaks(density: number[], threshold: number): number[] {
  const peaks: number[] = [];
  let inPeak = false;
  let peakStart = 0;

  for (let i = 0; i < density.length; i++) {
    if (density[i] >= threshold) {
      if (!inPeak) {
        peakStart = i;
        inPeak = true;
      }
    } else {
      if (inPeak) {
        peaks.push(Math.round((peakStart + i - 1) / 2));
        inPeak = false;
      }
    }
  }
  if (inPeak) {
    peaks.push(Math.round((peakStart + density.length - 1) / 2));
  }

  return peaks;
}

/**
 * Determine if a cell is black based on average brightness.
 */
function isCellBlack(
  imageData: ImageData,
  x: number,
  y: number,
  cellSize: number
): boolean {
  const data = imageData.data;
  const w = imageData.width;

  // Sample the center region of the cell (avoid grid lines)
  const margin = Math.max(3, Math.round(cellSize * 0.2));
  let totalBrightness = 0;
  let count = 0;

  for (let dy = margin; dy < cellSize - margin; dy++) {
    for (let dx = margin; dx < cellSize - margin; dx++) {
      const px = x + dx;
      const py = y + dy;
      if (px >= 0 && px < w && py >= 0 && py < imageData.height) {
        const i = (py * w + px) * 4;
        totalBrightness += (data[i] + data[i + 1] + data[i + 2]) / 3;
        count++;
      }
    }
  }

  const avgBrightness = count > 0 ? totalBrightness / count : 0;
  return avgBrightness < 100;
}

/**
 * Extract a cell image as a data URL for OCR.
 */
function extractCellImage(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  sourceImage: HTMLImageElement,
  x: number,
  y: number,
  cellSize: number
): string {
  const margin = Math.max(2, Math.round(cellSize * 0.15));
  const innerSize = cellSize - margin * 2;

  // Use a temporary canvas sized for the cell
  const tempCanvas = document.createElement("canvas");
  const scale = 3; // upscale for better OCR
  tempCanvas.width = innerSize * scale;
  tempCanvas.height = innerSize * scale;
  const tempCtx = tempCanvas.getContext("2d")!;

  // White background
  tempCtx.fillStyle = "white";
  tempCtx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);

  // Draw the cell region, scaled up
  tempCtx.drawImage(
    sourceImage,
    x + margin,
    y + margin,
    innerSize,
    innerSize,
    0,
    0,
    innerSize * scale,
    innerSize * scale
  );

  // Increase contrast: threshold to pure black/white
  const imgData = tempCtx.getImageData(0, 0, tempCanvas.width, tempCanvas.height);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    const brightness = (d[i] + d[i + 1] + d[i + 2]) / 3;
    const val = brightness > 140 ? 255 : 0;
    d[i] = val;
    d[i + 1] = val;
    d[i + 2] = val;
  }
  tempCtx.putImageData(imgData, 0, 0);

  return tempCanvas.toDataURL("image/png");
}

/**
 * Main parsing function: takes an image element, returns clue entries.
 */
export async function parseGrid(
  image: HTMLImageElement,
  onProgress?: (progress: ParseProgress) => void
): Promise<{ clues: ClueEntry[]; grid: GridCell[][] }> {
  const report = (stage: string, percent: number) => {
    onProgress?.({ stage, percent });
  };

  report("Analyzing grid structure...", 5);

  // Draw image to canvas to get pixel data
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(image, 0, 0);

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const { rows, cols, cellSize, offsetX, offsetY } = detectGrid(
    imageData,
    canvas.width,
    canvas.height
  );

  report(`Detected ${rows}x${cols} grid`, 10);

  // Build grid: determine black/white for each cell
  const grid: GridCell[][] = [];
  for (let r = 0; r < rows; r++) {
    grid[r] = [];
    for (let c = 0; c < cols; c++) {
      const x = offsetX + c * cellSize;
      const y = offsetY + r * cellSize;
      const black = isCellBlack(imageData, x, y, cellSize);
      grid[r][c] = {
        row: r,
        col: c,
        isBlack: black,
        letter: "",
        clueNumber: null,
      };
    }
  }

  // Collect white cells for OCR
  const whiteCells: { row: number; col: number; dataUrl: string }[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!grid[r][c].isBlack) {
        const x = offsetX + c * cellSize;
        const y = offsetY + r * cellSize;
        const dataUrl = extractCellImage(canvas, ctx, image, x, y, cellSize);
        whiteCells.push({ row: r, col: c, dataUrl });
      }
    }
  }

  report(`OCR on ${whiteCells.length} cells...`, 15);

  // Initialize Tesseract worker
  const worker = await Tesseract.createWorker("eng");
  await worker.setParameters({
    tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
    tessedit_pageseg_mode: Tesseract.PSM.SINGLE_CHAR,
  });

  // OCR each white cell
  for (let i = 0; i < whiteCells.length; i++) {
    const cell = whiteCells[i];
    const percent = 15 + Math.round((i / whiteCells.length) * 75);
    if (i % 10 === 0) {
      report(`Reading cell ${i + 1}/${whiteCells.length}...`, percent);
    }

    try {
      const result = await worker.recognize(cell.dataUrl);
      const text = result.data.text.trim().toUpperCase();
      // Take only the first letter
      const letter = text.match(/[A-Z]/)?.[0] ?? "?";
      grid[cell.row][cell.col].letter = letter;
    } catch {
      grid[cell.row][cell.col].letter = "?";
    }
  }

  await worker.terminate();

  report("Numbering clues...", 92);

  // Number cells and extract words per crossword rules
  let clueNum = 0;
  const clues: ClueEntry[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (grid[r][c].isBlack) continue;

      const startsAcross =
        (c === 0 || grid[r][c - 1].isBlack) &&
        c + 1 < cols &&
        !grid[r][c + 1].isBlack;

      const startsDown =
        (r === 0 || grid[r - 1][c].isBlack) &&
        r + 1 < rows &&
        !grid[r + 1][c].isBlack;

      if (startsAcross || startsDown) {
        clueNum++;
        grid[r][c].clueNumber = clueNum;

        if (startsAcross) {
          let word = "";
          for (let cc = c; cc < cols && !grid[r][cc].isBlack; cc++) {
            word += grid[r][cc].letter;
          }
          clues.push({ number: clueNum, direction: "A", word });
        }

        if (startsDown) {
          let word = "";
          for (let rr = r; rr < rows && !grid[rr][c].isBlack; rr++) {
            word += grid[rr][c].letter;
          }
          clues.push({ number: clueNum, direction: "D", word });
        }
      }
    }
  }

  report("Done!", 100);

  return { clues, grid };
}
