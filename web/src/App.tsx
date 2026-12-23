import { useEffect, useState } from "react";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3001";

export default function App() {
  const [message, setMessage] = useState("loading...");

  useEffect(() => {
    async function checkHealth() {
      try {
        const response = await fetch(`${API_URL}/health`);
        if (!response.ok) throw new Error(`API returned ${response.status}`);

        const data: { status: string } = await response.json();
        setMessage(data.status);
      } catch (error) {
        console.error(error);
        setMessage("could not reach the API");
      }
    }

    checkHealth();
  }, []);

  return (
    <main>
      <h1>Road Trip Share</h1>
      <p>API status: {message}</p>
    </main>
  );
}
