import { startup } from "@/lib/startup";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";

performance.mark("overfiles-main");
startup.then((data) => {
  performance.mark("overfiles-data");
  createRoot(document.getElementById("root")!).render(<App startup={data} />);
});
