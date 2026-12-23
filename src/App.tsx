import { Route, Switch } from "wouter";
import { useArrival } from "./lib/arrive";
import { Home } from "./pages/Home";
import { Lost } from "./pages/Lost";
import { NewRound } from "./pages/NewRound";
import { NotReady } from "./pages/NotReady";
import { Proof } from "./pages/Proof";
import { Room } from "./pages/Room";

const unbuilt = ["/solo", "/rounds", "/privacy"];

export function App() {
  useArrival();
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/new" component={NewRound} />
      <Route path="/r/:code" component={Room} />
      <Route path="/proof" component={Proof} />
      {unbuilt.map((path) => (
        <Route key={path} path={path} component={NotReady} />
      ))}
      <Route component={Lost} />
    </Switch>
  );
}
