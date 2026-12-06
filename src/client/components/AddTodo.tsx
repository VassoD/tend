import { type FormEvent, type ReactElement, type RefObject, useEffect, useState } from "react";
import type { ProjectRow } from "@/shared/types";

interface AddTodoProps {
  projects: ProjectRow[];
  defaultProject: string | null;
  inputRef: RefObject<HTMLInputElement | null>;
  onAdd: (project: string, text: string) => Promise<unknown>;
}

export function AddTodo({ projects, defaultProject, inputRef, onAdd }: AddTodoProps): ReactElement {
  const choices = projects.filter((project) => project.status !== "archived");
  const [project, setProject] = useState(defaultProject ?? choices[0]?.slug ?? "");
  const [text, setText] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (defaultProject) setProject(defaultProject);
  }, [defaultProject]);

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (text.trim().length === 0 || !project) return;
    setIsSaving(true);
    try {
      await onAdd(project, text);
      setText("");
    } catch {
      // The header banner shows the error; the text stays so nothing is lost.
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form className="add" onSubmit={submit}>
      <span className="add-plus" aria-hidden="true">
        +
      </span>
      <input
        ref={inputRef}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="Something you must not forget"
        aria-label="New todo"
        maxLength={500}
      />
      <select value={project} onChange={(event) => setProject(event.target.value)} aria-label="Project">
        {choices.map((choice) => (
          <option key={choice.slug} value={choice.slug}>
            {choice.name}
          </option>
        ))}
      </select>
      <button type="submit" disabled={isSaving || text.trim().length === 0}>
        Add
      </button>
      <kbd className="add-key">a</kbd>
    </form>
  );
}
