import { Route, Switch } from "wouter";
import { Home } from "./pages/Home";
import { NotReady } from "./pages/NotReady";

const unbuilt = ["/new", "/solo", "/r/:code", "/proof", "/rounds", "/privacy"];

export function App() {
  return (
    <main>
      <Switch>
        <Route path="/" component={Home} />
        {unbuilt.map((path) => (
          <Route key={path} path={path} component={NotReady} />
        ))}
      </Switch>
    </main>
  );
}
