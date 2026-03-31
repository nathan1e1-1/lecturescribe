import { createServer } from "node:http";

import { createApp } from "./app";
import { loadEnv } from "./config/env";

const start = async () => {
  const env = loadEnv();
  const app = await createApp(env);
  const server = createServer(app);

  server.listen(env.PORT, () => {
    console.log(`LectureScribe server listening on http://localhost:${env.PORT}`);
  });
};

void start().catch((error) => {
  console.error(error);
  process.exit(1);
});

