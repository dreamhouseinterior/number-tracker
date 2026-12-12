
import { Clock, Trash2 } from "lucide-react";
import {
  deleteNumber,
  updateNumber
} from "../services/api";

export default function NumberTable({
  records,
  onRefresh
}) {
  const correctRecord = async (record) => {
    const value = window.prompt(
      "Enter the correct number:",
      String(record.number)
    );

    if (value === null) return;

    if (!/^\d+$/.test(value)) {
      alert("Enter a valid whole number.");
      return;
    }

    const number = Number(value);

    if (!Number.isSafeInteger(number) || number > 999999) {
      alert("Number is outside the supported range.");
      return;
    }

    try {
      await updateNumber(record._id, number);
      onRefresh();
    } catch {
      alert("Unable to update number.");
    }
  };

  const removeRecord = async (id) => {
    if (!window.confirm("Delete this record?")) return;

    try {
      await deleteNumber(id);
      onRefresh();
    } catch {
      alert("Unable to delete record.");
    }
  };

  return (
    <section className="history-panel">

      <div className="section-heading">
        <div>
          <h2>Number History</h2>
          <p>Recently collected game numbers.</p>
        </div>

        <Clock size={22} />
      </div>

      <div className="table-wrapper">

        <table>
          <thead>
            <tr>
              <th>Number</th>
              <th>Date</th>
              <th>Time</th>
              <th>Confidence</th>
              <th>Verified</th>
              <th>Actions</th>
            </tr>
          </thead>

          <tbody>
            {records.length === 0 ? (
              <tr>
                <td colSpan="6" className="empty-row">
                  No numbers collected yet.
                </td>
              </tr>
            ) : (
              records.map(record => {
                const date = new Date(record.capturedAt);

                return (
                  <tr key={record._id}>
                    <td>
                      <strong className="number-value">
                        {record.number}
                      </strong>
                    </td>

                    <td>
                      {date.toLocaleDateString("en-IN")}
                    </td>

                    <td>
                      {date.toLocaleTimeString("en-IN")}
                    </td>

                    <td>
                      {record.confidence == null
                        ? "--"
                        : `${record.confidence.toFixed(1)}%`}
                    </td>

                    <td>
                      {record.verified ? "Yes" : "No"}
                    </td>

                    <td>
                      <div className="table-actions">
                        <button
                          title="Correct number"
                          onClick={() => correctRecord(record)}
                        >
                          Edit
                        </button>

                        <button
                          className="delete-btn"
                          title="Delete record"
                          onClick={() => removeRecord(record._id)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>

      </div>

    </section>
  );
}
