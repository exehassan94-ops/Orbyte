import { createServer, Router, json } from "orbyte-server";

const app = createServer();
const users = Router();

users.get("/", (_, res) => res.json({ message: "Users fetched" }));
users.get("/:id", (req, res) => res.json({ id: req.params.id }));
users.post("/", (_, res) => res.status(201).json({ message: "User created" }));

app.use(json());
app.use("/api/users", users);

await app.listen(8080);
process.once("SIGINT", () => app.close());
