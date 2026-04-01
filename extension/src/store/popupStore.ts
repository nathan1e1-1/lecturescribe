import type { LectureDocument } from "@lecturescribe/shared";
import { create } from "zustand";

import type { AppSession } from "../types/session";

export interface UploadQueueItem {
  id: string;
  file: File;
  name: string;
  size: number;
}

interface PopupStoreState {
  session: AppSession | null;
  documents: LectureDocument[];
  activeTab: "home" | "history";
  selectedDocumentId: string | null;
  searchQuery: string;
  uploadQueue: UploadQueueItem[];
  setSession: (session: AppSession | null) => void;
  setDocuments: (documents: LectureDocument[]) => void;
  setActiveTab: (tab: "home" | "history") => void;
  setSelectedDocumentId: (id: string | null) => void;
  setSearchQuery: (query: string) => void;
  addUploadFiles: (files: File[]) => void;
  removeUploadFile: (id: string) => void;
  moveUploadFile: (id: string, direction: -1 | 1) => void;
  clearUploadQueue: () => void;
}

export const usePopupStore = create<PopupStoreState>((set) => ({
  session: null,
  documents: [],
  activeTab: "home",
  selectedDocumentId: null,
  searchQuery: "",
  uploadQueue: [],
  setSession: (session) => set({ session }),
  setDocuments: (documents) => set({ documents }),
  setActiveTab: (activeTab) => set({ activeTab }),
  setSelectedDocumentId: (selectedDocumentId) => set({ selectedDocumentId }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  addUploadFiles: (files) =>
    set((state) => ({
      uploadQueue: [
        ...state.uploadQueue,
        ...files.map((file) => ({
          id: crypto.randomUUID(),
          file,
          name: file.name,
          size: file.size,
        })),
      ],
    })),
  removeUploadFile: (id) =>
    set((state) => ({
      uploadQueue: state.uploadQueue.filter((item) => item.id !== id),
    })),
  moveUploadFile: (id, direction) =>
    set((state) => {
      const index = state.uploadQueue.findIndex((item) => item.id === id);
      const nextIndex = index + direction;
      if (index === -1 || nextIndex < 0 || nextIndex >= state.uploadQueue.length) {
        return state;
      }

      const nextQueue = [...state.uploadQueue];
      const [item] = nextQueue.splice(index, 1);
      nextQueue.splice(nextIndex, 0, item);
      return { uploadQueue: nextQueue };
    }),
  clearUploadQueue: () => set({ uploadQueue: [] }),
}));
