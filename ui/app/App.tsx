import { Page } from "@dynatrace/strato-components-preview/layouts";
import React from "react";
import { Route, Routes } from "react-router-dom";
import { Header } from "./components/Header";
import { TrafficAnalyzer } from "./pages/TrafficAnalyzer";
import { DisclaimerModal } from "./components/DisclaimerModal";

export const App = () => {
  return (
    <>
      <DisclaimerModal />
      <Page>
      <Page.Header>
        <Header />
      </Page.Header>
      <Page.Main>
        <Routes>
          <Route path="/" element={<TrafficAnalyzer />} />
        </Routes>
      </Page.Main>
    </Page>
    </>
  );
};
