import { useState, useRef, useCallback } from "react";
import { parseGrid, ClueEntry, GridCell, ParseProgress } from "./gridParser";
import "./App.css";

function App() {
  const [image, setImage] = useState<string | null>(null);
  const [clues, setClues] = useState<ClueEntry[]>([]);
  const [grid, setGrid] = useState<GridCell[][] | null>(null);
  const [progress, setProgress] = useState<ParseProgress | null>(null);
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);

  const handleFile = useCallback((file: File) => {
    if (!file.type.startsWith("image/")) {
      setError("Please upload an image file.");
      return;
    }
    setError(null);
    setClues([]);
    setGrid(null);
    const url = URL.createObjectURL(file);
    setImage(url);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      const file = e.dataTransfer.files[0];
      if (file) handleFile(file);
    },
    [handleFile]
  );

  const handleParse = useCallback(async () => {
    if (!imgRef.current) return;
    setParsing(true);
    setError(null);
    setClues([]);
    setGrid(null);
    try {
      const result = await parseGrid(imgRef.current, setProgress);
      setClues(result.clues);
      setGrid(result.grid);
    } catch (err) {
      setError(`Parsing failed: ${err instanceof Error ? err.message : err}`);
    } finally {
      setParsing(false);
      setProgress(null);
    }
  }, []);

  const copyToClipboard = useCallback(() => {
    const text = clues
      .map((c) => `${c.number}${c.direction} ${c.word}`)
      .join("\n");
    navigator.clipboard.writeText(text);
  }, [clues]);

  const acrossClues = clues.filter((c) => c.direction === "A");
  const downClues = clues.filter((c) => c.direction === "D");

  return (
    <div className="app">
      <header>
        <h1>Crossword Parser</h1>
        <p className="subtitle">
          Upload a crossword grid image to extract numbered clues
        </p>
      </header>

      <main>
        {!image ? (
          <div
            className="dropzone"
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
          >
            <div className="dropzone-content">
              <svg
                width="48"
                height="48"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
              <p>Drop crossword image here or click to upload</p>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFile(file);
              }}
            />
          </div>
        ) : (
          <div className="workspace">
            <div className="image-panel">
              <img
                ref={imgRef}
                src={image}
                alt="Crossword grid"
                crossOrigin="anonymous"
              />
              <div className="image-actions">
                <button
                  className="btn primary"
                  onClick={handleParse}
                  disabled={parsing}
                >
                  {parsing ? "Parsing..." : "Parse Grid"}
                </button>
                <button
                  className="btn secondary"
                  onClick={() => {
                    setImage(null);
                    setClues([]);
                    setGrid(null);
                    setError(null);
                  }}
                >
                  Clear
                </button>
              </div>
              {progress && (
                <div className="progress">
                  <div
                    className="progress-bar"
                    style={{ width: `${progress.percent}%` }}
                  />
                  <span className="progress-text">{progress.stage}</span>
                </div>
              )}
            </div>

            {clues.length > 0 && (
              <div className="results-panel">
                <div className="results-header">
                  <h2>Clues</h2>
                  <button className="btn small" onClick={copyToClipboard}>
                    Copy All
                  </button>
                </div>
                <div className="clue-columns">
                  <div className="clue-column">
                    <h3>Across</h3>
                    <ul>
                      {acrossClues.map((c) => (
                        <li key={`${c.number}A`}>
                          <span className="clue-num">{c.number}A</span>
                          <span className="clue-word">{c.word}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="clue-column">
                    <h3>Down</h3>
                    <ul>
                      {downClues.map((c) => (
                        <li key={`${c.number}D`}>
                          <span className="clue-num">{c.number}D</span>
                          <span className="clue-word">{c.word}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {grid && (
                  <details className="grid-preview">
                    <summary>Grid Preview</summary>
                    <div className="grid-table">
                      {grid.map((row, r) => (
                        <div key={r} className="grid-row">
                          {row.map((cell, c) => (
                            <div
                              key={c}
                              className={`grid-cell ${cell.isBlack ? "black" : "white"}`}
                            >
                              {cell.clueNumber && (
                                <span className="cell-number">
                                  {cell.clueNumber}
                                </span>
                              )}
                              {!cell.isBlack && (
                                <span className="cell-letter">
                                  {cell.letter}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </div>
            )}
          </div>
        )}

        {error && <div className="error">{error}</div>}
      </main>
    </div>
  );
}

export default App;
