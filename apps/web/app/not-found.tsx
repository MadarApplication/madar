export default function NotFound() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-24">
      <h1 className="text-h1 font-bold">الصفحة دي مش موجودة</h1>
      <p className="pt-2 text-muted">ممكن يكون الرابط قديم أو مكتوب غلط.</p>
      <p className="pt-6">
        <a href="/" className="font-semibold text-action underline underline-offset-4">
          ارجع للرئيسية
        </a>
      </p>
    </main>
  );
}
