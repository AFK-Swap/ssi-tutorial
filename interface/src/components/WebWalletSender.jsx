"use client";
import React, { useState } from "react";
import {
  Card,
  CardHeader,
  CardBody,
  Typography,
  Button,
  Input,
  CardFooter,
} from "@material-tailwind/react";
import axios from "axios";

export function WebWalletSender() {
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    department: "",
    age: "",
  });
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState("");

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
  };


  const sendCredentialToWebWallet = async () => {
    setLoading(true);
    setError("");
    setSuccess(false);

    try {
      // First check for existing connection with this issuer
      const existingConnectionResponse = await axios.get('http://localhost:4000/v2/find-existing-connection', {
        params: {
          label: "Web Wallet Issuer",
          alias: "Web Wallet Issuer"
        }
      });
      
      let connectionId;
      
      if (existingConnectionResponse.data.found) {
        // Use existing connection
        connectionId = existingConnectionResponse.data.connection_id;
        console.log("Using existing connection for credential offer:", connectionId);
      } else {
        // No existing connection found - user must establish connection first
        setError("No trusted connection found with this issuer. Please establish connection first via QR code in the 'Establish Connection' section.");
        setLoading(false);
        return;
      }
      
      // Send credential offer through ACA-Py with unencrypted attributes
      // The wallet will handle encryption for storage only
      const response = await axios.post('http://localhost:4000/v2/issue-credential', {
        connectionId: connectionId,
        name: formData.name,
        email: formData.email,
        department: formData.department,
        age: formData.age
      });

      console.log("Credential offer sent via DIDComm:", response.data);
      setSuccess(true);
      
      // Reset form
      setFormData({ name: "", email: "", department: "", age: "" });
      
    } catch (error) {
      console.error("Error sending credential via DIDComm:", error);
      setError(error.response?.data?.message || error.message || "Failed to send credential");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    
    // Basic validation
    if (!formData.name || !formData.email || !formData.department || !formData.age) {
      setError("Please fill in all fields");
      return;
    }
    
    // Send credential directly - no encryption needed
    setError("");
    sendCredentialToWebWallet();
  };

  return (
    <div className="w-full px-32 py-16">
      <div className="text-center mb-12">
        <Typography variant="h2" color="blue-gray" className="mb-4">
          Send Credential to Web Wallet
        </Typography>
        <Typography variant="lead" color="gray">
          Send a credential offer directly to your VR Web Wallet with SwapPC as the issuer
        </Typography>
      </div>

      <Card className="w-full max-w-[48rem] mx-auto">
        <CardHeader
          shadow={false}
          floated={false}
          className="m-0 grid place-items-center px-4 py-8 text-center"
        >
          <div className="mb-4 h-20 p-6 text-white bg-gradient-to-tr from-blue-600 to-blue-400 rounded-full grid place-items-center">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={1.5}
              stroke="currentColor"
              className="w-10 h-10"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M15 9h3.75M15 12h3.75M15 15h3.75M4.5 19.5h15a2.25 2.25 0 002.25-2.25V6.75A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25v10.5A2.25 2.25 0 004.5 19.5zm6-10.125a1.875 1.875 0 11-3.75 0 1.875 1.875 0 013.75 0z"
              />
            </svg>
          </div>
          <Typography variant="h4" color="blue-gray">
            SwapPC Employee Credential
          </Typography>
          <Typography color="gray" className="mt-1 font-normal">
            Enter employee details to issue credential
          </Typography>
        </CardHeader>

        <CardBody className="flex flex-col gap-4">
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded">
              {error}
            </div>
          )}
          
          {success && (
            <div className="bg-green-50 border border-green-200 text-green-700 px-4 py-3 rounded">
              Credential offer sent successfully to your web wallet! Check your notifications.
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <div className="mb-4">
              <Input
                type="text"
                name="name"
                label="Full Name"
                value={formData.name}
                onChange={handleInputChange}
                required
                className="!border-t-blue-gray-200 focus:!border-t-gray-900"
                labelProps={{
                  className: "before:content-none after:content-none",
                }}
              />
            </div>

            <div className="mb-4">
              <Input
                type="email"
                name="email"
                label="Email Address"
                value={formData.email}
                onChange={handleInputChange}
                required
                className="!border-t-blue-gray-200 focus:!border-t-gray-900"
                labelProps={{
                  className: "before:content-none after:content-none",
                }}
              />
            </div>

            <div className="mb-4">
              <Input
                type="text"
                name="department"
                label="Department"
                value={formData.department}
                onChange={handleInputChange}
                required
                className="!border-t-blue-gray-200 focus:!border-t-gray-900"
                labelProps={{
                  className: "before:content-none after:content-none",
                }}
              />
            </div>

            <div className="mb-6">
              <Input
                type="number"
                name="age"
                label="Age"
                value={formData.age}
                onChange={handleInputChange}
                required
                min="18"
                max="120"
                className="!border-t-blue-gray-200 focus:!border-t-gray-900"
                labelProps={{
                  className: "before:content-none after:content-none",
                }}
              />
            </div>
          </form>
        </CardBody>

        <CardFooter className="pt-0">
          <Button
            onClick={handleSubmit}
            disabled={loading}
            className="w-full"
            loading={loading}
          >
            {loading ? "Sending..." : "Send Credential to Web Wallet"}
          </Button>
          
          <Typography variant="small" className="mt-6 flex justify-center">
            Issuer: SwapPC
            <br />
            Target: VR Web Wallet (localhost:3001)
          </Typography>
        </CardFooter>
      </Card>

    </div>
  );
}