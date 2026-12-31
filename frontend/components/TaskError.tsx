/** チェックの切り替えに失敗した理由を、画面の下に出す */
export function TaskError({ error, onClose }: { error: string | null; onClose: () => void }) {
  if (error === null) return null;
  return (
    <div className="toast toast-center z-50">
      <div role="alert" className="alert alert-error">
        <span>{error}</span>
        <button type="button" className="btn btn-ghost btn-xs" onClick={onClose}>
          閉じる
        </button>
      </div>
    </div>
  );
}
