
import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL,
  timeout: 15000
});

export const saveNumber = async (data) => {
  const response = await api.post("/numbers", data);
  return response.data;
};

export const getNumbers = async (page = 1) => {
  const response = await api.get("/numbers", {
    params: { page, limit: 100 }
  });
  return response.data;
};

export const getStatistics = async () => {
  const response = await api.get("/numbers/statistics");
  return response.data;
};

export const updateNumber = async (id, number) => {
  const response = await api.patch(`/numbers/${id}`, {
    number
  });
  return response.data;
};

export const deleteNumber = async (id) => {
  const response = await api.delete(`/numbers/${id}`);
  return response.data;
};

export const exportNumbers = async () => {
  const response = await api.get("/numbers/export", {
    responseType: "blob"
  });

  const url = window.URL.createObjectURL(response.data);
  const link = document.createElement("a");

  link.href = url;
  link.download = "number-history.xlsx";
  link.click();

  window.URL.revokeObjectURL(url);
};
