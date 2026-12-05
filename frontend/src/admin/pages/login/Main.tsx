import React, { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useMutation } from "@apollo/client";
import { Flex, Text } from "@chakra-ui/react";
import { ADMIN_LOGIN } from "../../../gql/loginRequests";
import useSession from "../../../hooks/useSession";
import * as ROUTES from "../../../constants/routes";
import LoadingScreen from "../../../ui/screens/LoadingScreen";
import { ADMIN, RELIEF } from "../../../constants/roles";
import WidgetContainer from "../../../ui/containers/WidgetContainer";
import DropdownInput from "../../../ui/inputs/DropdownInput";
import PasswordInput from "../../../ui/inputs/PasswordInput";
import OrangeButton from "../../../ui/buttons/OrangeButton";

export default function AdminLoginPage() {
  const navigate = useNavigate();

  const sessionState = useSession([ADMIN, RELIEF]);
  const [error, setError] = useState("");

  const [role, setRole] = useState("");
  const [password, setPassword] = useState("");

  const [adminLogin, { loading: adminLoginLoading }] = useMutation(
    ADMIN_LOGIN,
    {
      onCompleted: (data) => {
        localStorage.setItem("token", data.adminLogin.token);
        navigate(ROUTES.ADMIN_HOME_PAGE);
      },
      onError: (err: Error) => {
        setError(err.message);
      },
    }
  );

  const handleSubmit = () => {
    setError("");
    if (!role || !password) {
      setError("missing required fields");
    } else {
      adminLogin({ variables: { role, password } });
    }
  };

  if (sessionState.status === "loading") {
    return <LoadingScreen />;
  }

  if (sessionState.status === "done" && sessionState.session !== null) {
    return <Navigate to={ROUTES.ADMIN_HOME_PAGE} replace />;
  }

  // The session check only decides whether to skip this page, so if it fails
  // we still show the form (signing in replaces whatever token is stored).
  const shownError =
    error || (sessionState.status === "error" ? sessionState.message : "");

  return (
    <Flex
      w="100vw"
      h="100vh"
      alignItems="center"
      justifyContent="center"
      bg="white"
    >
      <Flex
        width="700px"
        h="350px"
        bg="brand.primaryLight"
        borderRadius="8px"
        boxShadow="lg"
        flexDir="row"
        alignItems="center"
        justifyContent="space-around"
      >
        <Flex width="30%" marginLeft="3vw">
          <img width="100%" src="/assets/logo.png" alt="Marillac Place Logo" />
        </Flex>

        <WidgetContainer
          loading={adminLoginLoading}
          error=""
          width="fit-content"
          height="fit-content"
          paddingX="25px"
          paddingY="25px"
        >
          <Flex flexDir="column">
            <Text textStyle="h2">Sign In</Text>
            <Text textStyle="b1">Please enter your login information.</Text>
          </Flex>

          <Flex flexDir="column" gap="10px" my="20px">
            <DropdownInput
              size="medium"
              placeholder="Select Role"
              current_value={role}
              update_action={setRole}
              value_options={{
                "Administrative Staff": ADMIN,
                "Relief Staff": RELIEF,
              }}
            />

            <PasswordInput
              size="medium"
              current_value={password}
              update_action={setPassword}
            />

            {shownError && (
              <Text textStyle="b1" fontWeight="600" color="indicate.brightRed">
                {shownError}
              </Text>
            )}
          </Flex>

          <OrangeButton
            label="Sign In"
            action={handleSubmit}
            is_active={false}
          />
        </WidgetContainer>
      </Flex>
    </Flex>
  );
}
