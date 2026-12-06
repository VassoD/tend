import { type FormEvent, type ReactElement, type RefObject, useState } from "react";
import type { ProjectRow } from "@/shared/types";

interface AddTodoProps {
  projects: ProjectRow[];
  inputRef: RefObject<HTMLInputElement | null>;
  onAdd: (project: string, text: string, due?: string) => Promise<unknown>;
}

export function AddTodo({ projects, inputRef, onAdd }: AddTodoProps): ReactElement {
  const choices = projects.filter((project) => project.status === "active");
  const [project, setProject] = useState(choices[0]?.slug ?? "");
  const [text, setText] = useState("");
  const [due, setDue] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const target = project || choices[0]?.slug;
    if (text.trim().length === 0 || !target) return;
    setIsSaving(true);
    try {
      await onAdd(target, text, due || undefined);
      setText("");
      setDue("");
    } catch {
      // The banner at the top says what failed; the text stays so nothing is lost.
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form className="add" onSubmit={submit} aria-labelledby="add-title">
      <div className="add-head">
        <h2 id="add-title" className="section-title">
          Write it down
        </h2>
        <kbd>a</kbd>
      </div>
      <input
        ref={inputRef}
        className="add-text"
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="What must you not forget?"
        aria-label="New todo"
        aria-keyshortcuts="a"
        maxLength={500}
      />
      <div className="add-row">
        <label>
          for
          <select value={project} onChange={(event) => setProject(event.target.value)}>
            {choices.map((choice) => (
              <option key={choice.slug} value={choice.slug}>
                {choice.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          by
          <input
            type="date"
            value={due}
            onChange={(event) => setDue(event.target.value)}
            aria-label="Due date, optional"
          />
        </label>
        <button type="submit" className="add-keep" disabled={isSaving || text.trim().length === 0}>
          Add
        </button>
      </div>
    </form>
  );
}
