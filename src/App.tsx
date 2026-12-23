import { Route, Switch } from "wouter";
import { Home } from "./pages/Home";
import { NotReady } from "./pages/NotReady";
import { Proof } from "./pages/Proof";

const unbuilt = ["/new", "/solo", "/r/:code", "/rounds", "/privacy"];

export function App() {
  return (
    <main>
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/proof" component={Proof} />
        {unbuilt.map((path) => (
          <Route key={path} path={path} component={NotReady} />
        ))}
      </Switch>
    </main>
  );
}
