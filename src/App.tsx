import { Route, Switch } from "wouter";
import { useArrival } from "./lib/arrive";
import { Home } from "./pages/Home";
import { Lost } from "./pages/Lost";
import { NewRound } from "./pages/NewRound";
import { Privacy } from "./pages/Privacy";
import { Proof } from "./pages/Proof";
import { Room } from "./pages/Room";
import { Rounds } from "./pages/Rounds";
import { Solo } from "./pages/Solo";

export function App() {
  useArrival();
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/new" component={NewRound} />
      <Route path="/solo" component={Solo} />
      <Route path="/r/:code" component={Room} />
      <Route path="/proof" component={Proof} />
      <Route path="/rounds" component={Rounds} />
      <Route path="/privacy" component={Privacy} />
      <Route component={Lost} />
    </Switch>
  );
}
