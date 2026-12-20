import { app } from "./app.js";

// Render sets PORT in production. Locally we use 3001.
const port = Number(process.env.PORT) || 3001;

app.listen(port, (error) => {
  if (error) throw error;
  console.log(`API listening on http://localhost:${port}`);
});
