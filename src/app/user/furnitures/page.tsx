"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { apiFor, extractErrorMessage, fieldErrors } from "@/lib/api";
import { firstImageFromSource, FURNITURE_STATUS_META, resolveImage } from "@/lib/utils";
import type { Brand, Category, Furniture } from "@/lib/types";
import { Spinner, EmptyState, useConfirm } from "@/components/ui/Misc";
import { Stamp } from "@/components/ui/Stamp";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { TextField, TextareaField, SelectField } from "@/components/ui/Field";
import { FileUploadField } from "@/components/ui/FileUploadField";

type Mode = "category" | "brand";

interface FormState {
  name: string;
  description: string;
  categoryMode: Mode;
  category_id: string;
  category_text: string;
  brandMode: Mode;
  brand_id: string;
  brand_text: string;
  images: { name: string; preview: string; file: File | null; existingImageId?: string }[];
}

const emptyForm: FormState = {
  name: "",
  description: "",
  categoryMode: "category",
  category_id: "",
  category_text: "",
  brandMode: "brand",
  brand_id: "",
  brand_text: "",
  images: [],
};

export default function FurnituresPage() {
  const [furnitures, setFurnitures] = useState<Furniture[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Furniture | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const { confirm, dialog } = useConfirm();

  function load() {
    setLoading(true);
    apiFor("user")
      .get("/user/furnitures")
      .then(({ data }) => setFurnitures(data.data.items))
      .catch(() => toast.error("Gagal memuat furnitur."))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load();
    apiFor("user").get("/user/categories").then(({ data }) => setCategories(data.data)).catch(() => {});
    apiFor("user").get("/user/brands").then(({ data }) => setBrands(data.data)).catch(() => {});
  }, []);

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setErrors({});
    setModalOpen(true);
  }

  function openEdit(f: Furniture) {
    setEditing(f);
    const existing: Array<{ id: string; image_url: string }> = (f.images && f.images.length > 0
      ? f.images
      : [f.image1, f.image2, f.image3, f.image4, f.image5, f.image6].filter(Boolean).map((url, i) => ({ id: String(i), image_url: url as string }))
    ) as Array<{ id: string; image_url: string }>;
    setForm({
      name: f.name,
      description: f.description ?? "",
      categoryMode: f.category_id ? "category" : "brand",
      category_id: f.category_id ?? "",
      category_text: f.category_text ?? "",
      brandMode: f.brand_id ? "brand" : "category",
      brand_id: f.brand_id ?? "",
      brand_text: f.brand_text ?? "",
      images: existing.map((img) => ({
        name: img.image_url,
        preview: resolveImage(img.image_url) ?? img.image_url,
        file: null,
        existingImageId: img.id,
      })),
    });
    setErrors({});
    setModalOpen(true);
  }

  async function onSubmit() {
    setSaving(true);
    setErrors({});

    const hasFiles = form.images.some((img) => img.file !== null);
    const isEditing = Boolean(editing);

    try {
      const basePayload: Record<string, unknown> = { name: form.name };
      if (form.description) basePayload.description = form.description;
      if (form.categoryMode === "category" && form.category_id) basePayload.category_id = form.category_id;
      else if (form.category_text) basePayload.category_text = form.category_text;
      if (form.brandMode === "brand" && form.brand_id) basePayload.brand_id = form.brand_id;
      else if (form.brand_text) basePayload.brand_text = form.brand_text;

      if (isEditing) {
        // Determine which existing images were removed from the form
        const currentIds = form.images
          .map((img) => img.existingImageId)
          .filter((id): id is string => Boolean(id));
        const existingIds = (editing!.images ?? [])
          .map((img) => (typeof img === "string" ? "" : img.id))
          .filter((id): id is string => Boolean(id));
        const removed = existingIds.filter((id) => !currentIds.includes(id));
        if (removed.length > 0) {
          basePayload.remove_images = JSON.stringify(removed);
        }

        // 1. Update text fields + remove images (JSON)
        await apiFor("user").put(`/user/furnitures/${editing!.id}/json`, basePayload);

        // 2. Upload new images one by one (POST each)
        for (const img of form.images) {
          if (img.file) {
            const fd = new FormData();
            fd.append("image", img.file, img.file.name);
            await apiFor("user").post(`/user/furnitures/${editing!.id}/images`, fd);
          }
        }
      } else {
        // Create: POST with files
        if (hasFiles) {
          const fd = new FormData();
          fd.append("name", form.name);
          if (form.description) fd.append("description", form.description);
          if (form.categoryMode === "category" && form.category_id) fd.append("category_id", form.category_id);
          else if (form.category_text) fd.append("category_text", form.category_text);
          if (form.brandMode === "brand" && form.brand_id) fd.append("brand_id", form.brand_id);
          else if (form.brand_text) fd.append("brand_text", form.brand_text);
          form.images.forEach((img) => {
            if (img.file) fd.append("images[]", img.file, img.file.name);
          });
          await apiFor("user").post("/user/furnitures", fd);
        } else {
          await apiFor("user").post("/user/furnitures", basePayload);
        }
      }

      toast.success(editing ? "Furniture updated successfully." : "Furniture added successfully.");
      setModalOpen(false);
      load();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(extractErrorMessage(err, "Gagal menyimpan furnitur."));
    } finally {
      setSaving(false);
    }
  }

  async function onDelete(f: Furniture) {
    const ok = await confirm("Delete furniture", `Delete "${f.name}" from your furniture list?`, true);
    if (!ok) return;
    try {
      await apiFor("user").delete(`/user/furnitures/${f.id}`);
      toast.success("Furniture deleted.");
      load();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Gagal menghapus furnitur."));
    }
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1 text-xs uppercase tracking-widest text-teak">Your items</p>
          <h1 className="text-base text-ink">My furniture</h1>
          <p className="mt-1 max-w-2xl text-sm text-ink-soft">Manage furniture you can offer for swap.</p>
        </div>
        <Button size="sm" onClick={openCreate}>
          <Plus className="size-3.5" />
          Add furniture
        </Button>
      </div>

      {loading ? (
        <Spinner />
      ) : furnitures.length === 0 ? (
        <EmptyState title="No furniture yet" description="Add your first furniture to start swapping." />
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {furnitures.map((f) => {
            const meta = FURNITURE_STATUS_META[f.status];
            const img = firstImageFromSource(f);
            const editable = f.status === "available" || f.status === "rejected";
            return (
              <div key={f.id} className="overflow-hidden rounded-md border border-line bg-surface">
                <div className="aspect-[4/3] w-full bg-paper-deep">
                  {img ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={img} alt={f.name} className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full items-center justify-center font-mono text-xs text-ink-soft">
                      No image
                    </div>
                  )}
                </div>
                <div className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-base text-ink">{f.name}</p>
                    <Stamp label={meta.label} color={meta.color} bg={meta.bg} className="text-[10px]" />
                  </div>
                  <p className="mt-1 text-xs text-ink-soft">
                    {f.brand?.name ?? f.brand_text ?? "No brand"} ·{" "}
                    {f.category?.name ?? f.category_text ?? "No category"}
                  </p>
                  <div className="mt-3 flex gap-2">
                    <Button variant="secondary" size="sm" disabled={!editable} onClick={() => openEdit(f)}>
                      <Pencil className="size-3.5" />
                      Edit
                    </Button>
                    <Button variant="ghost" size="sm" disabled={!editable} onClick={() => onDelete(f)}>
                      <Trash2 className="size-3.5" />
                      Delete
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Edit furniture" : "Add furniture"}
      >
        <div className="flex flex-col gap-4">
          <TextField
            label="Furniture name"
            required
            value={form.name}
            error={errors.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          />

          <div>
            <span className="mb-1.5 block text-sm text-ink">
              K Category <span className="text-rust">*</span>
            </span>
            <div className="mb-2 flex gap-4 text-xs text-ink-soft">
              <label className="flex items-center gap-1.5">
                <input
                  type="radio"
                  checked={form.categoryMode === "category"}
                  onChange={() => setForm((f) => ({ ...f, categoryMode: "category" }))}
                />
                Choose from master
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="radio"
                  checked={form.categoryMode === "brand"}
                  onChange={() => setForm((f) => ({ ...f, categoryMode: "brand" }))}
                />
                Tulis manual
              </label>
            </div>
            {form.categoryMode === "category" ? (
              <SelectField
                error={errors.category_id}
                value={form.category_id}
                onChange={(e) => setForm((f) => ({ ...f, category_id: e.target.value }))}
              >
                <option value="">— Select category —</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </SelectField>
            ) : (
              <TextField
                placeholder="e.g. Chair"
                error={errors.category_text}
                value={form.category_text}
                onChange={(e) => setForm((f) => ({ ...f, category_text: e.target.value }))}
              />
            )}
          </div>

          <div>
            <span className="mb-1.5 block text-sm text-ink">
              Brand <span className="text-rust">*</span>
            </span>
            <div className="mb-2 flex gap-4 text-xs text-ink-soft">
              <label className="flex items-center gap-1.5">
                <input
                  type="radio"
                  checked={form.brandMode === "brand"}
                  onChange={() => setForm((f) => ({ ...f, brandMode: "brand" }))}
                />
                Choose from master
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="radio"
                  checked={form.brandMode === "category"}
                  onChange={() => setForm((f) => ({ ...f, brandMode: "category" }))}
                />
                Tulis manual
              </label>
            </div>
            {form.brandMode === "brand" ? (
              <SelectField
                error={errors.brand_id}
                value={form.brand_id}
                onChange={(e) => setForm((f) => ({ ...f, brand_id: e.target.value }))}
              >
                <option value="">— Select brand —</option>
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </SelectField>
            ) : (
              <TextField
                placeholder="e.g. Custom"
                error={errors.brand_text}
                value={form.brand_text}
                onChange={(e) => setForm((f) => ({ ...f, brand_text: e.target.value }))}
              />
            )}
          </div>

          <TextareaField
            label="Description"
            hint="Opsional"
            value={form.description}
            error={errors.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          />

          <FileUploadField
            label="Image (File)"
            value={form.images}
            onChange={(images) => setForm((f) => ({ ...f, images }))}
          />

          <div className="mt-1 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={onSubmit} loading={saving}>
              Save
            </Button>
          </div>
        </div>
      </Modal>
      {dialog}
    </div>
  );
}
