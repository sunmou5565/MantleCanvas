import { createApp } from "./app.js";
import express from "express";

const app = createApp();
app.use(express.static("dist"));
const port = Number(process.env.PORT || 3210);
app.listen(port, "127.0.0.1", () =>
  console.log(`MantleCanvas http://127.0.0.1:${port}`),
);
