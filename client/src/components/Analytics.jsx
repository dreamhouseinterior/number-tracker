
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid
} from "recharts";

export default function Analytics({ statistics }) {
  const frequencies = statistics?.frequencies || [];

  const chartData = frequencies
    .slice(0, 15)
    .map(item => ({
      number: String(item._id),
      frequency: item.count
    }))
    .reverse();

  const mostFrequent = frequencies[0];

  return (
    <section className="analytics-panel">

      <div className="section-heading">
        <div>
          <h2>Number Analytics</h2>
          <p>Historical number distribution.</p>
        </div>
      </div>

      <div className="analytics-summary">

        <div className="analytics-card">
          <span>Total records</span>
          <strong>{statistics?.total || 0}</strong>
        </div>

        <div className="analytics-card">
          <span>Unique numbers</span>
          <strong>{frequencies.length}</strong>
        </div>

        <div className="analytics-card">
          <span>Most frequent</span>
          <strong>
            {mostFrequent
              ? mostFrequent._id
              : "--"}
          </strong>
        </div>

      </div>

      <h3>Top 15 numbers by frequency</h3>

      {chartData.length > 0 ? (
        <div className="chart-container">
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="number" />
              <YAxis allowDecimals={false} />
              <Tooltip />
              <Bar
                dataKey="frequency"
                name="Occurrences"
                fill="#4779e8"
                radius={[5, 5, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="empty-row">
          Collect numbers to view analytics.
        </p>
      )}

    </section>
  );
}
