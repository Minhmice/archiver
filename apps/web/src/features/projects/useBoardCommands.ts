import { useCallback, useState } from "react";
import { api, type Board } from "../../api";

export function useBoardCommands(projectId: string, onBoard: (board: Board) => void) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = useCallback(async (type: string, payload: object, expectedRevision?: number) => {
    setPending(true);
    setError(null);
    try {
      const result = await api.command(projectId, type, payload, expectedRevision);
      if (result.board) onBoard(result.board);
      return result;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Command failed";
      setError(message);
      throw cause;
    } finally {
      setPending(false);
    }
  }, [onBoard, projectId]);
  return { submit, pending, error };
}
