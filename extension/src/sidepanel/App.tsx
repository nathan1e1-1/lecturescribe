import { ExpandedNoteApp } from "../app/ExpandedNoteApp";
import { MainApp } from "../app/MainApp";

export const App = () => {
  const searchParams = new URLSearchParams(window.location.search);
  const view = searchParams.get("view");

  if (view === "expanded") {
    return <ExpandedNoteApp documentId={searchParams.get("documentId")} />;
  }

  return <MainApp />;
};
