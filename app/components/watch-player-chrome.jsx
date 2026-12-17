"use client";

import { useState } from "react";

export default function WatchPlayerChrome({ onBack, brightness, onBrightnessChange }) {
  const [brightnessOpen, setBrightnessOpen] = useState(false);
  const safeBrightness = Math.min(1.5, Math.max(0.5, Number(brightness) || 1));

  return (
    <div className="watch-player-chrome" aria-label="Player page controls">
      <button
        type="button"
        className="watch-player-back"
        onClick={onBack}
        aria-label="Back to Situla"
        title="Back"
      >
        <i className="bi bi-arrow-left" aria-hidden="true" />
      </button>

      <div className="watch-player-display">
        <button
          type="button"
          className="watch-player-display-trigger"
          onClick={() => setBrightnessOpen((open) => !open)}
          aria-label="Screen brightness controls"
          aria-expanded={brightnessOpen}
          title="Screen brightness"
        >
          <i className="bi bi-brightness-high" aria-hidden="true" />
        </button>
        {brightnessOpen && (
          <div className="watch-player-display-panel">
            <label htmlFor="situla-player-brightness">
              <span>Screen brightness</span>
              <output>{Math.round(safeBrightness * 100)}%</output>
            </label>
            <input
              id="situla-player-brightness"
              type="range"
              min="0.5"
              max="1.5"
              step="0.05"
              value={safeBrightness}
              onChange={(event) => onBrightnessChange(Number(event.target.value))}
            />
            <p>Volume and video quality are controlled in the Vidly player.</p>
          </div>
        )}
      </div>
    </div>
  );
}
