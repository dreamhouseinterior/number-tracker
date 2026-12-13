
import { useEffect, useRef, useState, useCallback } from "react";
import { createWorker } from "tesseract.js";
import {
  Monitor,
  Square,
  Play,
  Square as StopIcon,
  ScanLine
} from "lucide-react";

import { saveNumber } from "../services/api";

export default function ScreenCapture({ onSaved, onStatus }) {
  const videoRef = useRef(null);
  const wrapperRef = useRef(null);

  const streamRef = useRef(null);
  const workerRef = useRef(null);
  const timerRef = useRef(null);

  const busyRef = useRef(false);
  const mountedRef = useRef(false);
  const capturingRef = useRef(false);

  const selectionRef = useRef(null);

  // Duplicate and stable-reading detection
  const lastSavedRef = useRef(null);
  const candidateRef = useRef(null);
  const candidateCountRef = useRef(0);

  const sessionIdRef = useRef(crypto.randomUUID());

  const [streaming, setStreaming] = useState(false);
  const [capturing, setCapturing] = useState(false);

  const [selection, setSelection] = useState(null);
  const [dragStart, setDragStart] = useState(null);

  const [status, setStatus] = useState("Not connected");

  const [detected, setDetected] = useState(null);
  const [savedNumber, setSavedNumber] = useState(null);
  const [savedCount, setSavedCount] = useState(0);

  const [error, setError] = useState("");
  const [ocrLoading, setOcrLoading] = useState(false);

  const updateStatus = useCallback(
    (message) => {
      setStatus(message);
      onStatus?.(message);
    },
    [onStatus]
  );

  const clearCaptureTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // Keep the selected region available to OCR
  useEffect(() => {
    selectionRef.current = selection;
  }, [selection]);

  // Stop OCR but keep screen sharing connected
  const stopCapture = useCallback(() => {
    clearCaptureTimer();

    capturingRef.current = false;
    setCapturing(false);

    updateStatus("Capture stopped");
  }, [clearCaptureTimer, updateStatus]);

  // Disconnect screen sharing
  const stopEverything = useCallback(() => {
    clearCaptureTimer();

    capturingRef.current = false;

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        track.stop();
      });

      streamRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setStreaming(false);
    setCapturing(false);
    setSelection(null);
    selectionRef.current = null;
    setDragStart(null);

    updateStatus("Screen disconnected");
  }, [clearCaptureTimer, updateStatus]);

  // Select game screen
  const startScreen = async () => {
    try {
      setError("");

      if (!navigator.mediaDevices?.getDisplayMedia) {
        throw new Error(
          "Screen capture is not supported. Use Chrome or Edge."
        );
      }

      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 15 },
        audio: false
      });

      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;

      const video = videoRef.current;

      if (!video) {
        throw new Error("Video element not available.");
      }

      video.srcObject = stream;
      await video.play();

      const videoTrack = stream.getVideoTracks()[0];

      videoTrack.addEventListener(
        "ended",
        stopEverything,
        { once: true }
      );

      setStreaming(true);

      updateStatus(
        "Screen connected. Select the newest multiplier."
      );
    } catch (err) {
      console.error("Screen capture error:", err);
      setError(err.message || "Unable to access screen.");
    }
  };

  // Mouse coordinates relative to the preview
  const getPointerPosition = (event) => {
    const rect = wrapperRef.current.getBoundingClientRect();

    return {
      x: Math.max(
        0,
        Math.min(rect.width, event.clientX - rect.left)
      ),
      y: Math.max(
        0,
        Math.min(rect.height, event.clientY - rect.top)
      )
    };
  };

  const handlePointerDown = (event) => {
    if (!streaming || capturing || event.button !== 0) return;

    const point = getPointerPosition(event);

    event.currentTarget.setPointerCapture(event.pointerId);

    setDragStart(point);

    const newSelection = {
      x: point.x,
      y: point.y,
      width: 0,
      height: 0
    };

    setSelection(newSelection);
    selectionRef.current = newSelection;
  };

  const handlePointerMove = (event) => {
    if (!dragStart || capturing) return;

    const point = getPointerPosition(event);

    const newSelection = {
      x: Math.min(dragStart.x, point.x),
      y: Math.min(dragStart.y, point.y),
      width: Math.abs(point.x - dragStart.x),
      height: Math.abs(point.y - dragStart.y)
    };

    setSelection(newSelection);
    selectionRef.current = newSelection;
  };

  const handlePointerUp = () => {
    setDragStart(null);
  };

  // Initialize Tesseract OCR
  const initializeOCR = async () => {
    if (workerRef.current) {
      return workerRef.current;
    }

    setOcrLoading(true);

    try {
      const worker = await createWorker("eng");

      if (!mountedRef.current) {
        await worker.terminate();
        return null;
      }

      await worker.setParameters({
        // Allow digits, decimal point and multiplier x
        tessedit_char_whitelist: "0123456789.xX",

        // Treat selected region as one line
        tessedit_pageseg_mode: "7"
      });

      workerRef.current = worker;

      return worker;
    } finally {
      if (mountedRef.current) {
        setOcrLoading(false);
      }
    }
  };

  // Extract a multiplier from OCR text
  const extractMultiplier = (text) => {
    if (!text) return null;

    const cleaned = text
      .replace(/,/g, ".")
      .replace(/\s+/g, "");

    const match = cleaned.match(
      /(\d{1,6}(?:\.\d{1,4})?)\s*[xX]?/
    );

    if (!match) return null;

    const numericValue = Number(match[1]);

    if (
      !Number.isFinite(numericValue) ||
      numericValue < 0 ||
      numericValue > 999999
    ) {
      return null;
    }

    return {
      number: numericValue,
      rawValue: `${match[1]}x`
    };
  };

  // Read the selected multiplier
  const readSelectedNumber = async () => {
    if (
      busyRef.current ||
      !capturingRef.current ||
      !videoRef.current ||
      !wrapperRef.current ||
      !workerRef.current
    ) {
      return;
    }

    const selected = selectionRef.current;

    if (!selected) return;

    busyRef.current = true;

    try {
      const video = videoRef.current;

      const rect = wrapperRef.current.getBoundingClientRect();

      if (
        !video.videoWidth ||
        !video.videoHeight ||
        !rect.width ||
        !rect.height
      ) {
        return;
      }

      // Convert preview coordinates into actual video pixels
      const scaleX = video.videoWidth / rect.width;
      const scaleY = video.videoHeight / rect.height;

      const x = Math.round(selected.x * scaleX);
      const y = Math.round(selected.y * scaleY);

      const width = Math.round(selected.width * scaleX);
      const height = Math.round(selected.height * scaleY);

      if (width < 5 || height < 5) {
        return;
      }

      // Enlarge the selected region for better OCR
      const canvas = document.createElement("canvas");
      const scale = 5;

      canvas.width = width * scale;
      canvas.height = height * scale;

      const context = canvas.getContext("2d", {
        willReadFrequently: true
      });

      if (!context) {
        throw new Error("Unable to create image canvas.");
      }

      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";

      context.drawImage(
        video,
        x,
        y,
        width,
        height,
        0,
        0,
        canvas.width,
        canvas.height
      );

      // Improve contrast while preserving colored text
      const image = context.getImageData(
        0,
        0,
        canvas.width,
        canvas.height
      );

      const pixels = image.data;

      for (let i = 0; i < pixels.length; i += 4) {
        const brightness =
          0.299 * pixels[i] +
          0.587 * pixels[i + 1] +
          0.114 * pixels[i + 2];

        const enhanced = Math.max(
          0,
          Math.min(255, (brightness - 65) * 1.8)
        );

        pixels[i] = enhanced;
        pixels[i + 1] = enhanced;
        pixels[i + 2] = enhanced;
      }

      context.putImageData(image, 0, 0);

      // Run OCR
      const result = await workerRef.current.recognize(canvas);

      if (!capturingRef.current || !mountedRef.current) {
        return;
      }

      const rawText = result.data.text.trim();
      const confidence = result.data.confidence;

      console.log("OCR raw text:", rawText);
      console.log("OCR confidence:", confidence);

      const multiplier = extractMultiplier(rawText);

      if (
        !multiplier ||
        !Number.isFinite(confidence) ||
        confidence < 35
      ) {
        updateStatus(
          rawText
            ? `Reading text: ${rawText}`
            : "Looking for newest multiplier..."
        );

        candidateRef.current = null;
        candidateCountRef.current = 0;

        return;
      }

      const { number, rawValue } = multiplier;

      setDetected({
        number,
        rawValue,
        confidence
      });

      updateStatus(`Detected ${rawValue}. Confirming reading...`);

      // Require two consecutive matching OCR readings
      if (candidateRef.current === rawValue) {
        candidateCountRef.current += 1;
      } else {
        candidateRef.current = rawValue;
        candidateCountRef.current = 1;
      }

      if (candidateCountRef.current < 2) {
        return;
      }

      // Do not repeatedly save the same visible multiplier
      if (lastSavedRef.current === rawValue) {
        updateStatus(`Already saved: ${rawValue}`);
        return;
      }

      if (!capturingRef.current) return;

      updateStatus(`Saving ${rawValue}...`);

      const response = await saveNumber({
        rawValue,
        number,
        sessionId: sessionIdRef.current,
        capturedAt: new Date().toISOString(),
        source: "screen-ocr",
        confidence
      });

      lastSavedRef.current = rawValue;

      setSavedNumber({
        number,
        rawValue,
        time: new Date()
      });

      setSavedCount((count) => count + 1);

      onSaved?.(response.data);

      updateStatus(`Successfully saved: ${rawValue}`);

      console.log("Multiplier saved:", rawValue);

    } catch (err) {
      console.error("Multiplier detection error:", err);

      if (mountedRef.current) {
        setError(
          err.response?.data?.message ||
          err.message ||
          "Unable to detect or save multiplier."
        );

        updateStatus("Error while detecting or saving.");
      }
    } finally {
      busyRef.current = false;

      // Schedule the next OCR scan
      if (
        capturingRef.current &&
        mountedRef.current
      ) {
        timerRef.current = setTimeout(
          readSelectedNumber,
          350
        );
      }
    }
  };

  // Start automatic capture
  const startCapture = async () => {
    if (!streaming) {
      setError("Connect your game screen first.");
      return;
    }

    const selected = selectionRef.current;

    if (
      !selected ||
      selected.width < 5 ||
      selected.height < 5
    ) {
      setError("Please select the newest multiplier first.");
      return;
    }

    try {
      setError("");

      updateStatus("Initializing OCR engine...");

      const worker = await initializeOCR();

      if (!worker || !mountedRef.current) return;

      sessionIdRef.current = crypto.randomUUID();

      lastSavedRef.current = null;
      candidateRef.current = null;
      candidateCountRef.current = 0;

      setDetected(null);
      setSavedNumber(null);
      setSavedCount(0);

      clearCaptureTimer();

      capturingRef.current = true;
      setCapturing(true);

      updateStatus("Capture running... Looking for multiplier.");

      readSelectedNumber();

    } catch (err) {
      console.error("OCR initialization error:", err);

      capturingRef.current = false;
      setCapturing(false);

      setError(err.message || "Unable to initialize OCR.");
    }
  };

  const clearSelection = () => {
    if (capturing) return;

    const empty = null;

    setSelection(empty);
    selectionRef.current = empty;

    setDragStart(null);
    setDetected(null);
    setSavedNumber(null);

    updateStatus("Selection cleared");
  };

  // Component cleanup
  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;

      clearTimeout(timerRef.current);

      capturingRef.current = false;

      streamRef.current?.getTracks().forEach((track) => {
        track.stop();
      });

      streamRef.current = null;

      if (workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
      }
    };
  }, []);

  return (
    <section className="capture-panel">

      <div className="section-heading">
        <div>
          <h2>Screen Capture</h2>
          <p>
            Select the newest multiplier from the game history.
          </p>
        </div>

        <span className={streaming ? "status-live" : "status-offline"}>
          {streaming ? "Connected" : "Disconnected"}
        </span>
      </div>

      <div className="capture-actions">
        {!streaming ? (
          <button
            className="primary-btn"
            onClick={startScreen}
          >
            <Monitor size={18} />
            Select Screen
          </button>
        ) : (
          <>
            {!capturing ? (
              <button
                className="primary-btn"
                onClick={startCapture}
                disabled={ocrLoading}
              >
                <Play size={18} />
                {ocrLoading ? "Loading OCR..." : "Start Capture"}
              </button>
            ) : (
              <button
                className="danger-btn"
                onClick={stopCapture}
              >
                <StopIcon size={18} />
                Stop Capture
              </button>
            )}

            <button
              className="secondary-btn"
              onClick={stopEverything}
            >
              Disconnect
            </button>
          </>
        )}

        <button
          className="secondary-btn"
          onClick={clearSelection}
          disabled={!streaming || capturing}
        >
          <Square size={16} />
          Clear Selection
        </button>
      </div>

      <div className="capture-screen">
        <div
          ref={wrapperRef}
          className="screen-wrapper"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <video
            ref={videoRef}
            className="screen-video"
            muted
            playsInline
          />

          {streaming && !capturing && (
            <div className="selection-hint">
              Drag around the LEFTMOST newest multiplier only.
            </div>
          )}

          {selection && (
            <div
              className="selection-box"
              style={{
                left: selection.x,
                top: selection.y,
                width: selection.width,
                height: selection.height
              }}
            />
          )}
        </div>

        {!streaming && (
          <div className="screen-placeholder">
            <Monitor size={48} />
            <p>Connect your game screen to begin.</p>
          </div>
        )}
      </div>

      <div className="detection-info">
        <div>
          <span>Latest detected multiplier</span>
          <strong>
            {detected ? detected.rawValue : "--"}
          </strong>
        </div>

        <div>
          <span>OCR confidence</span>
          <strong>
            {detected
              ? `${detected.confidence.toFixed(1)}%`
              : "--"}
          </strong>
        </div>

        <div>
          <span>Current status</span>
          <strong className="small-status">
            {status}
          </strong>
        </div>

        <div>
          <span>Multipliers saved this session</span>
          <strong>{savedCount}</strong>
        </div>
      </div>

      {savedNumber && (
        <div className="saved-number-info">
          <ScanLine size={18} />

          <div>
            <strong>
              {savedNumber.rawValue} saved successfully
            </strong>

            <p>
              Numeric value: {savedNumber.number}
            </p>

            <p>
              {savedNumber.time.toLocaleTimeString("en-IN")}
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="error-message">
          {error}
        </div>
      )}

      <div className="capture-instructions">
        <h3>How to use</h3>

        <ol>
          <li>Click Select Screen.</li>
          <li>Choose your game browser window.</li>
          <li>Select only the leftmost newest multiplier, including its x.</li>
          <li>Click Start Capture.</li>
          <li>The OCR will check the selected area repeatedly.</li>
          <li>New recognized multipliers will be saved automatically.</li>
          <li>Click Stop Capture when finished.</li>
        </ol>
      </div>

    </section>
  );
}
