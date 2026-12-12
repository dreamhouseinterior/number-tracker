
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
  // DOM references
  const videoRef = useRef(null);
  const wrapperRef = useRef(null);

  // Screen and OCR references
  const streamRef = useRef(null);
  const workerRef = useRef(null);
  const timerRef = useRef(null);

  // Capture references
  const busyRef = useRef(false);
  const mountedRef = useRef(false);
  const capturingRef = useRef(false);

  // Duplicate prevention
  const lastSavedRef = useRef(null);

  // Session reference
  const sessionIdRef = useRef(crypto.randomUUID());

  // React states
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

  // Update status
  const updateStatus = useCallback(
    (message) => {
      setStatus(message);
      onStatus?.(message);
    },
    [onStatus]
  );

  // Clear next OCR timer
  const clearCaptureTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // Stop capture only
  const stopCapture = useCallback(() => {
    clearCaptureTimer();

    capturingRef.current = false;
    setCapturing(false);

    updateStatus("Capture stopped");
  }, [clearCaptureTimer, updateStatus]);

  // Disconnect screen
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
    setDragStart(null);

    updateStatus("Screen disconnected");
  }, [clearCaptureTimer, updateStatus]);

  // Start screen sharing
  const startScreen = async () => {
    try {
      setError("");

      if (!navigator.mediaDevices?.getDisplayMedia) {
        throw new Error(
          "Screen capture is not supported. Use Chrome or Edge."
        );
      }

      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: 10
        },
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
        "Screen connected. Drag to select number area."
      );
    } catch (err) {
      console.error("Screen capture error:", err);

      setError(
        err.message || "Unable to access screen."
      );
    }
  };

  // Get mouse position relative to video wrapper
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

  // Mouse selection start
  const handlePointerDown = (event) => {
    if (!streaming || capturing) return;
    if (event.button !== 0) return;

    const point = getPointerPosition(event);

    event.currentTarget.setPointerCapture(event.pointerId);

    setDragStart(point);

    setSelection({
      x: point.x,
      y: point.y,
      width: 0,
      height: 0
    });
  };

  // Mouse selection movement
  const handlePointerMove = (event) => {
    if (!dragStart || capturing) return;

    const point = getPointerPosition(event);

    setSelection({
      x: Math.min(dragStart.x, point.x),
      y: Math.min(dragStart.y, point.y),
      width: Math.abs(point.x - dragStart.x),
      height: Math.abs(point.y - dragStart.y)
    });
  };

  // Mouse selection end
  const handlePointerUp = () => {
    setDragStart(null);
  };

  // Initialize OCR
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
        tessedit_char_whitelist: "0123456789",
        tessedit_pageseg_mode: "7"
      });

      workerRef.current = worker;

      return worker;
    } finally {
      setOcrLoading(false);
    }
  };

  // Read selected screen area
  const readSelectedNumber = async () => {
    if (
      busyRef.current ||
      !capturingRef.current ||
      !videoRef.current ||
      !wrapperRef.current ||
      !selection ||
      !workerRef.current
    ) {
      return;
    }

    busyRef.current = true;

    try {
      const video = videoRef.current;

      const rect =
        wrapperRef.current.getBoundingClientRect();

      if (
        !video.videoWidth ||
        !video.videoHeight ||
        !rect.width ||
        !rect.height
      ) {
        return;
      }

      // Convert screen coordinates to actual video pixels
      const scaleX = video.videoWidth / rect.width;
      const scaleY = video.videoHeight / rect.height;

      const x = Math.round(selection.x * scaleX);
      const y = Math.round(selection.y * scaleY);

      const width = Math.round(
        selection.width * scaleX
      );

      const height = Math.round(
        selection.height * scaleY
      );

      if (width < 5 || height < 5) return;

      // Create enlarged cropped canvas
      const canvas = document.createElement("canvas");

      const scale = 4;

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

      // Perform OCR
      const result =
        await workerRef.current.recognize(canvas);

      if (!capturingRef.current || !mountedRef.current) {
        return;
      }

      const rawText = result.data.text.trim();

      const confidence = result.data.confidence;

      console.log("OCR detected:", rawText);
      console.log("OCR confidence:", confidence);

      // Extract a single integer
      const matches = rawText.match(/\d+/g);

      if (!matches || matches.length !== 1) {
        return;
      }

      const number = Number(matches[0]);

      // Validate seconds: 0 to 59
      if (
  !Number.isSafeInteger(number) ||
        number < 0 ||
        number > 999999 ||
        !Number.isFinite(confidence) ||
        confidence < 80
      ) {
        console.log("Rejected OCR reading:", number);
        return;
      }

      // Update latest detected number
      setDetected({
        number,
        confidence
      });

      // Skip only if the same number is still being displayed
      if (lastSavedRef.current === number) {
        return;
      }

      if (!capturingRef.current) {
        return;
      }

      updateStatus(`Saving number ${number}...`);

      // Save directly to MongoDB
      const response = await saveNumber({
        number,
        sessionId: sessionIdRef.current,
        capturedAt: new Date().toISOString(),
        source: "screen-ocr",
        confidence
      });

      lastSavedRef.current = number;

      setSavedNumber({
        number,
        time: new Date()
      });

      setSavedCount((count) => count + 1);

      // Notify dashboard
      onSaved?.(response.data);

      updateStatus(`Successfully saved: ${number}`);

      console.log("Number saved:", number);

    } catch (err) {
      console.error("Number detection error:", err);

      if (mountedRef.current) {
        setError(
          err.response?.data?.message ||
          err.message ||
          "Unable to detect or save number."
        );

        updateStatus("Error while saving number");
      }
    } finally {
      busyRef.current = false;

      // Schedule next read after current OCR processing finishes
      if (
        capturingRef.current &&
        mountedRef.current
      ) {
        timerRef.current = setTimeout(
          readSelectedNumber,
          250
        );
      }
    }
  };

  // Start OCR capture
  const startCapture = async () => {
    if (!streaming) {
      setError("Connect your game screen first.");
      return;
    }

    if (
      !selection ||
      selection.width < 5 ||
      selection.height < 5
    ) {
      setError("Please select the number area first.");
      return;
    }

    try {
      setError("");

      updateStatus("Initializing OCR engine...");

      const worker = await initializeOCR();

      if (!worker || !mountedRef.current) return;

      // New capture session
      sessionIdRef.current = crypto.randomUUID();

      // Reset session history
      lastSavedRef.current = null;

      setDetected(null);
      setSavedNumber(null);
      setSavedCount(0);

      clearCaptureTimer();

      capturingRef.current = true;
      setCapturing(true);

      updateStatus("Capture running...");

      // First read immediately
      readSelectedNumber();

    } catch (err) {
      console.error("OCR initialization error:", err);

      capturingRef.current = false;

      setCapturing(false);

      setError(
        err.message || "Unable to initialize OCR."
      );
    }
  };

  // Clear region
  const clearSelection = () => {
    if (capturing) return;

    setSelection(null);
    setDragStart(null);

    setDetected(null);
    setSavedNumber(null);

    updateStatus("Selection cleared");
  };

  // Component lifecycle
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

      {/* Header */}
      <div className="section-heading">
        <div>
          <h2>Screen Capture</h2>

          <p>
            Select the game screen and drag over the
            number display area.
          </p>
        </div>

        <span
          className={
            streaming ? "status-live" : "status-offline"
          }
        >
          {streaming ? "Connected" : "Disconnected"}
        </span>
      </div>

      {/* Controls */}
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

                {ocrLoading
                  ? "Loading OCR..."
                  : "Start Capture"}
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

      {/* Screen Preview */}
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
              Drag your mouse to select number area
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

            <p>
              Connect your game screen to begin.
            </p>
          </div>
        )}
      </div>

      {/* Detection Information */}
      <div className="detection-info">
        <div>
          <span>Latest detected number</span>

          <strong>
            {detected ? detected.number : "--"}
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
          <span>Numbers saved this session</span>

          <strong>{savedCount}</strong>
        </div>
      </div>

      {/* Latest Saved Number */}
      {savedNumber && (
        <div className="saved-number-info">
          <ScanLine size={18} />

          <div>
            <strong>
              Number {savedNumber.number} saved successfully
            </strong>

            <p>
              {savedNumber.time.toLocaleTimeString("en-IN")}
            </p>
          </div>
        </div>
      )}

      {/* Errors */}
      {error && (
        <div className="error-message">
          {error}
        </div>
      )}

      {/* Instructions */}
      <div className="capture-instructions">
        <h3>How to use</h3>

        <ol>
          <li>Click Select Screen.</li>
          <li>Choose your game browser window.</li>
          <li>Drag over the seconds display.</li>
          <li>Click Start Capture.</li>
          <li>New valid readings will be saved automatically.</li>
          <li>Click Stop Capture when finished.</li>
        </ol>
      </div>

    </section>
  );
}












// import { useEffect, useRef, useState, useCallback } from "react";
// import { createWorker } from "tesseract.js";
// import {
//   Monitor,
//   Square,
//   Play,
//   Square as StopIcon,
//   RefreshCw,
//   ScanLine
// } from "lucide-react";

// import { saveNumber } from "../services/api";

// export default function ScreenCapture({
//   onSaved,
//   onStatus
// }) {
//   // DOM references
//   const videoRef = useRef(null);
//   const wrapperRef = useRef(null);

//   // Screen and OCR references
//   const streamRef = useRef(null);
//   const workerRef = useRef(null);
//   const timerRef = useRef(null);

//   // Capture state references
//   const busyRef = useRef(false);
//   const mountedRef = useRef(false);
//   const capturingRef = useRef(false);

//   // Detection references
//   const lastSavedRef = useRef(null);
//   const candidateRef = useRef(null);
//   const candidateCountRef = useRef(0);

//   // Session reference
//   const sessionIdRef = useRef(crypto.randomUUID());

//   // React states
//   const [streaming, setStreaming] = useState(false);
//   const [capturing, setCapturing] = useState(false);

//   const [selection, setSelection] = useState(null);
//   const [dragStart, setDragStart] = useState(null);

//   const [status, setStatus] = useState("Not connected");

//   const [detected, setDetected] = useState(null);
//   const [savedNumber, setSavedNumber] = useState(null);

//   const [error, setError] = useState("");
//   const [ocrLoading, setOcrLoading] = useState(false);

//   // Update status
//   const updateStatus = useCallback((message) => {
//     setStatus(message);
//     onStatus?.(message);
//   }, [onStatus]);

//   // Cleanup timer
//   const clearCaptureTimer = () => {
//     if (timerRef.current) {
//       clearInterval(timerRef.current);
//       timerRef.current = null;
//     }
//   };

//   // Stop capture only
//   const stopCapture = useCallback(() => {
//     clearCaptureTimer();

//     capturingRef.current = false;
//     busyRef.current = false;

//     setCapturing(false);

//     updateStatus("Capture stopped");
//   }, [updateStatus]);

//   // Disconnect screen
//   const stopEverything = useCallback(() => {
//     clearCaptureTimer();

//     capturingRef.current = false;
//     busyRef.current = false;

//     if (streamRef.current) {
//       streamRef.current.getTracks().forEach((track) => {
//         track.stop();
//       });

//       streamRef.current = null;
//     }

//     if (videoRef.current) {
//       videoRef.current.srcObject = null;
//     }

//     setStreaming(false);
//     setCapturing(false);
//     setSelection(null);
//     setDragStart(null);

//     updateStatus("Screen disconnected");
//   }, [updateStatus]);

//   // Start screen sharing
//   const startScreen = async () => {
//     try {
//       setError("");

//       if (!navigator.mediaDevices?.getDisplayMedia) {
//         throw new Error(
//           "Screen capture is not supported. Use Chrome or Edge."
//         );
//       }

//       const stream =
//         await navigator.mediaDevices.getDisplayMedia({
//           video: {
//             frameRate: 10
//           },
//           audio: false
//         });

//       if (!mountedRef.current) {
//         stream.getTracks().forEach((track) => track.stop());
//         return;
//       }

//       streamRef.current = stream;

//       const video = videoRef.current;

//       if (!video) {
//         throw new Error("Video element not available.");
//       }

//       video.srcObject = stream;

//       await video.play();

//       const videoTrack = stream.getVideoTracks()[0];

//       videoTrack.addEventListener(
//         "ended",
//         stopEverything,
//         { once: true }
//       );

//       setStreaming(true);

//       updateStatus(
//         "Screen connected. Drag to select number area."
//       );

//     } catch (err) {
//       console.error("Screen capture error:", err);

//       setError(
//         err.message || "Unable to access screen."
//       );
//     }
//   };

//   // Get mouse position relative to video wrapper
//   const getPointerPosition = (event) => {
//     const rect =
//       wrapperRef.current.getBoundingClientRect();

//     return {
//       x: Math.max(
//         0,
//         Math.min(rect.width, event.clientX - rect.left)
//       ),

//       y: Math.max(
//         0,
//         Math.min(rect.height, event.clientY - rect.top)
//       )
//     };
//   };

//   // Mouse selection start
//   const handlePointerDown = (event) => {
//     if (!streaming || capturing) return;

//     if (event.button !== 0) return;

//     const point = getPointerPosition(event);

//     event.currentTarget.setPointerCapture(
//       event.pointerId
//     );

//     setDragStart(point);

//     setSelection({
//       x: point.x,
//       y: point.y,
//       width: 0,
//       height: 0
//     });
//   };

//   // Mouse selection movement
//   const handlePointerMove = (event) => {
//     if (!dragStart || capturing) return;

//     const point = getPointerPosition(event);

//     setSelection({
//       x: Math.min(dragStart.x, point.x),

//       y: Math.min(dragStart.y, point.y),

//       width: Math.abs(point.x - dragStart.x),

//       height: Math.abs(point.y - dragStart.y)
//     });
//   };

//   // Mouse selection end
//   const handlePointerUp = () => {
//     setDragStart(null);
//   };

//   // Initialize OCR
//   const initializeOCR = async () => {
//     if (workerRef.current) {
//       return workerRef.current;
//     }

//     setOcrLoading(true);

//     try {
//       const worker = await createWorker("eng");

//       if (!mountedRef.current) {
//         await worker.terminate();
//         return null;
//       }

//       await worker.setParameters({
//         tessedit_char_whitelist: "0123456789",
//         tessedit_pageseg_mode: "7"
//       });

//       workerRef.current = worker;

//       return worker;

//     } finally {
//       setOcrLoading(false);
//     }
//   };

//   // Read selected screen area
//   const readSelectedNumber = async () => {
//     if (
//       busyRef.current ||
//       !capturingRef.current ||
//       !videoRef.current ||
//       !wrapperRef.current ||
//       !selection ||
//       !workerRef.current
//     ) {
//       return;
//     }

//     busyRef.current = true;

//     try {
//       const video = videoRef.current;

//       const rect =
//         wrapperRef.current.getBoundingClientRect();

//       if (
//         !video.videoWidth ||
//         !video.videoHeight ||
//         !rect.width ||
//         !rect.height
//       ) {
//         return;
//       }

//       // Convert screen coordinates to actual video pixels
//       const scaleX = video.videoWidth / rect.width;
//       const scaleY = video.videoHeight / rect.height;

//       const x = Math.round(selection.x * scaleX);
//       const y = Math.round(selection.y * scaleY);

//       const width = Math.round(
//         selection.width * scaleX
//       );

//       const height = Math.round(
//         selection.height * scaleY
//       );

//       if (width < 5 || height < 5) return;

//       // Create cropped canvas
//       const canvas = document.createElement("canvas");

//       canvas.width = width * 3;
//       canvas.height = height * 3;

//       const context = canvas.getContext("2d", {
//         willReadFrequently: true
//       });

//       if (!context) {
//         throw new Error("Unable to create image canvas.");
//       }

//       context.imageSmoothingEnabled = false;

//       context.drawImage(
//         video,
//         x,
//         y,
//         width,
//         height,
//         0,
//         0,
//         canvas.width,
//         canvas.height
//       );

//       // Perform OCR
//       const result =
//         await workerRef.current.recognize(canvas);

//       if (!capturingRef.current || !mountedRef.current) {
//         return;
//       }

//       const rawText = result.data.text.trim();

//       console.log("OCR detected:", rawText);

//       // Accept only one integer
//       const matches = rawText.match(/\d+/g);

//       if (!matches || matches.length !== 1) {
//         candidateRef.current = null;
//         candidateCountRef.current = 0;
//         return;
//       }

//       const number = Number(matches[0]);

//       const confidence = result.data.confidence;

//       if (
//         !Number.isSafeInteger(number) ||
//         number < 0 ||
//         number > 999999 ||
//         confidence < 70
//       ) {
//         return;
//       }

//       setDetected({
//         number,
//         confidence
//       });

//       // Confirm number using repeated readings
//       if (candidateRef.current === number) {
//         candidateCountRef.current += 1;
//       } else {
//         candidateRef.current = number;
//         candidateCountRef.current = 1;
//       }

//       if (candidateCountRef.current < 2) {
//         return;
//       }

//       // Do not save the same visible number repeatedly
//       if (lastSavedRef.current === number) {
//         return;
//       }

//       updateStatus(`Saving number ${number}...`);

//       // Save to MongoDB through backend API
//       const response = await saveNumber({
//         number,

//         sessionId: sessionIdRef.current,

//         capturedAt: new Date().toISOString(),

//         confidence
//       });

//       if (!capturingRef.current || !mountedRef.current) {
//         return;
//       }

//       lastSavedRef.current = number;

//       setSavedNumber({
//         number,
//         time: new Date()
//       });

//       // Notify dashboard
//       onSaved?.(response.data);

//       updateStatus(`Successfully saved: ${number}`);

//     } catch (err) {
//       console.error("Number detection error:", err);

//       if (mountedRef.current) {
//         setError(
//           err.response?.data?.message ||
//           err.message ||
//           "Unable to detect number."
//         );
//       }

//     } finally {
//       busyRef.current = false;
//     }
//   };

//   // Start OCR capture
//   const startCapture = async () => {
//     if (!streaming) {
//       setError("Connect your game screen first.");
//       return;
//     }

//     if (
//       !selection ||
//       selection.width < 5 ||
//       selection.height < 5
//     ) {
//       setError("Please select the number area first.");
//       return;
//     }

//     try {
//       setError("");

//       updateStatus("Initializing OCR engine...");

//       const worker = await initializeOCR();

//       if (!worker || !mountedRef.current) return;

//       // Generate a fresh session
//       const newSessionId = crypto.randomUUID();

//       sessionIdRef.current = newSessionId;

//       // Reset detection history
//       lastSavedRef.current = null;
//       candidateRef.current = null;
//       candidateCountRef.current = 0;

//       setDetected(null);
//       setSavedNumber(null);

//       capturingRef.current = true;

//       setCapturing(true);

//       updateStatus("Capture running...");

//       // Read screen every 1.5 seconds
//       timerRef.current = setInterval(() => {
//         readSelectedNumber();
//       }, 1500);

//       // Run initial read immediately
//       readSelectedNumber();

//     } catch (err) {
//       console.error("OCR initialization error:", err);

//       capturingRef.current = false;

//       setCapturing(false);

//       setError(err.message || "Unable to initialize OCR.");
//     }
//   };

//   // Clear region
//   const clearSelection = () => {
//     if (capturing) return;

//     setSelection(null);
//     setDragStart(null);

//     setDetected(null);
//     setSavedNumber(null);

//     updateStatus("Selection cleared");
//   };

//   // Component lifecycle
//   useEffect(() => {
//     mountedRef.current = true;

//     return () => {
//       mountedRef.current = false;

//       clearInterval(timerRef.current);

//       capturingRef.current = false;
//       busyRef.current = false;

//       streamRef.current?.getTracks().forEach((track) => {
//         track.stop();
//       });

//       streamRef.current = null;

//       if (workerRef.current) {
//         workerRef.current.terminate();
//         workerRef.current = null;
//       }
//     };
//   }, []);

//   return (
//     <section className="capture-panel">

//       {/* Header */}
//       <div className="section-heading">

//         <div>
//           <h2>Screen Capture</h2>

//           <p>
//             Select the game screen and drag over the
//             number display area.
//           </p>
//         </div>

//         <span
//           className={
//             streaming
//               ? "status-live"
//               : "status-offline"
//           }
//         >
//           {streaming ? "Connected" : "Disconnected"}
//         </span>

//       </div>

//       {/* Controls */}
//       <div className="capture-actions">

//         {!streaming ? (

//           <button
//             className="primary-btn"
//             onClick={startScreen}
//           >
//             <Monitor size={18} />
//             Select Screen
//           </button>

//         ) : (

//           <>
//             {!capturing ? (

//               <button
//                 className="primary-btn"
//                 onClick={startCapture}
//                 disabled={ocrLoading}
//               >
//                 <Play size={18} />

//                 {ocrLoading
//                   ? "Loading OCR..."
//                   : "Start Capture"}
//               </button>

//             ) : (

//               <button
//                 className="danger-btn"
//                 onClick={stopCapture}
//               >
//                 <StopIcon size={18} />
//                 Stop Capture
//               </button>

//             )}

//             <button
//               className="secondary-btn"
//               onClick={stopEverything}
//             >
//               Disconnect
//             </button>

//           </>

//         )}

//         <button
//           className="secondary-btn"
//           onClick={clearSelection}
//           disabled={!streaming || capturing}
//         >
//           <Square size={16} />
//           Clear Selection
//         </button>

//       </div>

//       {/* Screen Preview */}
//       <div className="capture-screen">

//         <div
//           ref={wrapperRef}
//           className="screen-wrapper"
//           onPointerDown={handlePointerDown}
//           onPointerMove={handlePointerMove}
//           onPointerUp={handlePointerUp}
//           onPointerCancel={handlePointerUp}
//         >

//           <video
//             ref={videoRef}
//             className="screen-video"
//             muted
//             playsInline
//           />

//           {/* Selection hint */}
//           {streaming && !capturing && (
//             <div className="selection-hint">
//               Drag your mouse to select number area
//             </div>
//           )}

//           {/* Selected area */}
//           {selection && (
//             <div
//               className="selection-box"
//               style={{
//                 left: selection.x,
//                 top: selection.y,
//                 width: selection.width,
//                 height: selection.height
//               }}
//             />
//           )}

//         </div>

//         {!streaming && (
//           <div className="screen-placeholder">

//             <Monitor size={48} />

//             <p>
//               Connect your game screen to begin.
//             </p>

//           </div>
//         )}

//       </div>

//       {/* Detection Information */}
//       <div className="detection-info">

//         <div>
//           <span>Latest detected number</span>

//           <strong>
//             {detected
//               ? detected.number
//               : "--"}
//           </strong>
//         </div>

//         <div>
//           <span>OCR confidence</span>

//           <strong>
//             {detected
//               ? `${detected.confidence.toFixed(1)}%`
//               : "--"}
//           </strong>
//         </div>

//         <div>
//           <span>Current status</span>

//           <strong className="small-status">
//             {status}
//           </strong>
//         </div>

//       </div>

//       {/* Latest Saved Number */}
//       {savedNumber && (
//         <div className="saved-number-info">

//           <ScanLine size={18} />

//           <div>
//             <strong>
//               Number {savedNumber.number} saved successfully
//             </strong>

//             <p>
//               {savedNumber.time.toLocaleTimeString("en-IN")}
//             </p>
//           </div>

//         </div>
//       )}

//       {/* Errors */}
//       {error && (
//         <div className="error-message">
//           {error}
//         </div>
//       )}

//       {/* Instructions */}
//       <div className="capture-instructions">

//         <h3>How to use</h3>

//         <ol>
//           <li>Click Select Screen.</li>
//           <li>Choose your game browser window.</li>
//           <li>Drag over the number display.</li>
//           <li>Click Start Capture.</li>
//           <li>Newly detected numbers will be saved automatically.</li>
//           <li>Click Stop Capture when finished.</li>
//         </ol>

//       </div>

//     </section>
//   );
// }
