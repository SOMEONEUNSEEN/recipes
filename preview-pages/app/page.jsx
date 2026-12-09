import examples from "../generated/examples.json";
import provenance from "../generated/provenance.json";
export default function Page() {
  return <><h1 className="text-2xl font-semibold mb-5">Ascend KV pool examples</h1>
    <ul className="space-y-3">{examples.map((ex) => <li key={ex.path}>
      <a className="text-vllm-blue hover:underline" href={ex.page}>{ex.model} · {ex.label}</a>
      {" · "}<a href={ex.json}>JSON</a>{" · "}<a href={ex.md}>Markdown</a>
    </li>)}</ul>
    <p className="mt-6 text-sm text-muted-foreground">
      <a className="underline" href={provenance.renderer}>Recipes renderer</a>{" · "}
      <a className="underline" href={provenance.source}>Ascend model configuration</a>
    </p>
  </>;
}
