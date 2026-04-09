import React from "react";
import ReactDOM from "react-dom/client";

import "../styles/globals.css";
import { RecorderWindowApp } from "../app/RecorderWindowApp";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <RecorderWindowApp />
  </React.StrictMode>,
);
