import { Suspense } from "react";
import Markdown from "react-markdown";
import { CommandBuilder } from "@/components/recipes/CommandBuilder";
import { toBuilderRecipe } from "@/lib/recipe-utils";
import { PreviewExports } from "../../preview-exports";
import recipes from "../../../generated/models.json";
import taxonomy from "../../../generated/taxonomy.json";
import strategies from "../../../generated/strategies.json";

export const dynamicParams = false;
export function generateStaticParams() {
  return Object.keys(recipes).map((id) => {
    const [org, model] = id.split("/");
    return { org, model };
  });
}
export default async function Page({ params }) {
  const { org, model } = await params;
  const recipe = recipes[org + "/" + model];
  const notes = (recipe.notes || []).map((note) => ({
    title: note.title || null, when: note.when || null, body: <Markdown>{note.body}</Markdown>,
  }));
  return <><h1 className="mb-5 text-2xl font-semibold">{recipe.hf_id}</h1><Suspense>
    <PreviewExports recipe={recipe} taxonomy={taxonomy} strategies={strategies}>
      <CommandBuilder recipe={toBuilderRecipe(recipe)} strategies={strategies} taxonomy={taxonomy} contextNotes={notes} />
    </PreviewExports>
  </Suspense></>;
}
