
import { useEffect, useState, useCallback } from "react";
import {
  Activity,
  Database,
  Download,
  RefreshCw
} from "lucide-react";

import ScreenCapture from "./ScreenCapture";
import NumberTable from "./NumberTable";
import Analytics from "./Analytics";

import {
  getNumbers,
  getStatistics,
  exportNumbers
} from "../services/api";

export default function Dashboard() {
  const [records, setRecords] = useState([]);
  const [statistics, setStatistics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("Not connected");

  const loadData = useCallback(async () => {
    try {
      const [history, stats] = await Promise.all([
        getNumbers(1),
        getStatistics()
      ]);

      setRecords(history.data);
      setStatistics(stats.data);

    } catch (error) {
      console.error("Dashboard loading error:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaved = () => {
    loadData();
  };

  return (
    <main className="dashboard">

      <header className="topbar">

        <div className="brand">
          <div className="brand-icon">
            <Activity size={24} />
          </div>

          <div>
            <h1>Number Tracker</h1>
            <p>Number collection and analysis system</p>
          </div>
        </div>

        <button
          className="secondary-btn"
          onClick={loadData}
        >
          <RefreshCw size={16} />
          Refresh
        </button>

      </header>

      <section className="welcome-section">
        <div>
          <span className="eyebrow">
            DATA COLLECTION PLATFORM
          </span>

          <h2>Monitor your game numbers.</h2>

          <p>
            Capture, store and analyse your historical
            number results.
          </p>
        </div>
      </section>

      <section className="overview-grid">

        <div className="overview-card">
          <Database size={22} />

          <span>Total collected</span>

          <strong>
            {statistics?.total || 0}
          </strong>
        </div>

        <div className="overview-card">
          <Activity size={22} />

          <span>Unique numbers</span>

          <strong>
            {statistics?.frequencies?.length || 0}
          </strong>
        </div>

        <div className="overview-card">
          <div className="live-dot" />

          <span>Capture status</span>

          <strong className="status-text">
            {status}
          </strong>
        </div>

      </section>

      <ScreenCapture
        onSaved={handleSaved}
        onStatus={setStatus}
      />

      <div className="export-section">

        <div>
          <h3>Export your data</h3>
          <p>Download your complete number history.</p>
        </div>

        <button
          className="primary-btn"
          onClick={exportNumbers}
        >
          <Download size={18} />
          Download Excel
        </button>

      </div>

      {loading ? (
        <div className="loading">Loading records...</div>
      ) : (
        <>
          <Analytics statistics={statistics} />

          <NumberTable
            records={records}
            onRefresh={loadData}
          />
        </>
      )}

      <footer className="footer">
        Number Tracker · Version 1.0 · Data collection
        and statistical analysis
      </footer>

    </main>
  );
}
